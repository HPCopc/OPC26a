/**
 * notify.ts
 * The registration emails: confirmation + invoice, attendee notes, receipts,
 * cancellations, replacements and payment reminders. Each is BCC'd to the
 * event's invoice address (registration@…) and replies go there too.
 * Sponsors never get an invoice from here: the office sends it by hand.
 */

import { formatCents, parseMeals, parseSettings, type EventSettings } from '../../shared/conferenceEvent';
import { paymentSummary, type Payment } from '../../shared/registration';
import {
  T, db, addressLines, attendeesOf, isSponsor, parseList,
  type AttendeeItem, type EventItem, type RegistrationItem,
} from './db';
import { sendMail, SENDER, type Attachment } from './mail';
import { buildPdf, personName, type DocKind } from './pdf';

const SITE = 'https://www.opportunitycrudes.com';

export type Loaded = {
  reg: RegistrationItem;
  attendees: AttendeeItem[];
  event: EventItem;
  settings: EventSettings;
};

export async function load(registrationId: string): Promise<Loaded> {
  const reg = (await db.get(T.reg, { id: registrationId })) as RegistrationItem | undefined;
  if (!reg) throw new Error('Registration not found');
  const [attendees, event] = await Promise.all([
    attendeesOf(registrationId),
    db.get(T.event, { eventId: reg.eventId }) as Promise<EventItem | undefined>,
  ]);
  if (!event) throw new Error(`Event ${reg.eventId} not found`);
  return { reg, attendees, event, settings: parseSettings(event.settings, '') };
}

const longDate = (ymd: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(ymd ?? '')
    ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : ymd ?? '';

const eventLine = (e: EventItem) => {
  const dates = e.startDate === e.endDate ? longDate(e.startDate) : `${longDate(e.startDate)} to ${longDate(e.endDate)}`;
  return [e.name, dates, [e.venue, e.city].filter(Boolean).join(', ')].filter(Boolean).join('\n');
};

const contactName = (r: RegistrationItem) =>
  personName({ firstName: r.contactFirstName, lastName: r.contactLastName }) || 'there';

/** What the row is, for the emails sponsors and registrants both get. */
const noun = (r: RegistrationItem) => (isSponsor(r) ? 'sponsorship' : 'registration');

const subj = (r: RegistrationItem, s: string) => `${r.isTest ? '[TEST] ' : ''}${s}`;

const office = (s: EventSettings) => s.invoiceEmail || SENDER;

/** For people whose account was created by the registration. */
const signInHelp = (s: EventSettings) => [
  `Didn't get your sign-in email, or it expired? Write to ${office(s)}`,
  'and we will send you a new one.',
];

const changedMind = (s: EventSettings, what = 'registration') => [
  '',
  `Changed your mind? Reply to this email or write to ${office(s)}`,
  `and we will reinstate your ${what}.`,
];

function signOff(s: EventSettings) {
  return [
    '',
    'If anything needs changing, reply to this email or write to',
    `${office(s)}.`,
    '',
    'Opportunity Crudes Conference',
    SITE,
  ].join('\n');
}

function howToPay(l: Loaded): string {
  const { reg, settings: s } = l;
  const out = [`Please quote ${reg.number} with your payment.`];
  if (s.checkPayableTo || s.checkMailingAddress) {
    out.push('', 'By check:');
    if (s.checkPayableTo) out.push(`  Payable to: ${s.checkPayableTo}`);
    if (s.checkMailingAddress) out.push(`  Mail to: ${s.checkMailingAddress.replace(/\n/g, '\n           ')}`);
  }
  if (s.wireInstructions) out.push('', 'By wire transfer:', ...s.wireInstructions.split('\n').map(x => `  ${x}`));
  return out.join('\n');
}

function attendeeLines(l: Loaded) {
  return l.attendees
    .filter(a => a.status === 'active')
    .map(a => `  - ${personName(a)} (${a.attendance === 'virtual' ? 'virtual' : 'in person'}) ${formatCents(a.priceCents ?? 0)}`)
    .join('\n');
}

const money = (l: Loaded) => paymentSummary(l.reg.totalCents ?? 0, parseList<Payment>(l.reg.payments));

async function pdf(kind: DocKind, l: Loaded): Promise<Attachment> {
  return {
    filename: `${kind === 'invoice' ? 'Invoice' : 'Receipt'}-${l.reg.number}.pdf`,
    content: await buildPdf(kind, l.reg, l.attendees, l.event),
  };
}

function mealText(l: Loaded, a: AttendeeItem) {
  if (a.attendance === 'virtual') return 'Virtual attendance (no meals).';
  const chosen = new Set(parseList<string>(a.meals));
  const meals = parseMeals(l.event.meals).filter(m => chosen.has(m.id));
  return meals.length
    ? `Meals: ${meals.map(m => `${longDate(m.day).replace(/, \d{4}$/, '')} ${m.label.toLowerCase()}`).join(', ')}.`
    : 'Meals: none selected.';
}

async function send(l: Loaded, to: string[], subject: string, text: string, attachments?: Attachment[]) {
  const officeAddr = office(l.settings);
  await sendMail({ to, subject: subj(l.reg, subject), text, attachments, replyTo: officeAddr, bcc: [officeAddr] });
}

// ── Registered ───────────────────────────────────────────────────────────────

/** Contact: confirmation + invoice. Each other attendee: a short note. */
export async function sendRegisteredEmails(registrationId: string) {
  const l = await load(registrationId);
  const { reg } = l;
  if (isSponsor(reg)) return sendSponsorConfirmed(l);
  const m = money(l);
  await send(l, [reg.contactEmail ?? ''], `Registration confirmed: ${reg.number}`, [
    `Dear ${contactName(reg)},`,
    '',
    `Thank you for registering for:`,
    eventLine(l.event),
    '',
    `Registration number: ${reg.number}`,
    'Attendees:',
    attendeeLines(l),
    '',
    `Total: ${formatCents(reg.totalCents ?? 0)}`,
    ...(m.balanceCents > 0 ? [`Payment due by: ${longDate(reg.dueDate ?? '')}`, '', 'Your invoice is attached.', '', howToPay(l)] : []),
    '',
    'Each attendee also receives their own confirmation. People without an',
    'account on our site are sent an invitation to set a password.',
    ...signInHelp(l.settings),
    signOff(l.settings),
  ].join('\n'), [await pdf('invoice', l)]);

  for (const a of l.attendees.filter(x => x.status === 'active' && x.email !== reg.contactEmail)) {
    await sendAttendeeNote(l, a);
  }
}

/** Sponsor: confirmation only, with the details the office needs for the invoice. */
async function sendSponsorConfirmed(l: Loaded) {
  const { reg } = l;
  const m = money(l);
  await send(l, [reg.contactEmail ?? ''], `Sponsorship confirmed: ${reg.number}`, [
    `Dear ${contactName(reg)},`,
    '',
    'Thank you for sponsoring:',
    eventLine(l.event),
    '',
    `Sponsorship number: ${reg.number}`,
    `Sponsorship type: ${reg.sponsorLevel ?? ''}`,
    `Amount: ${formatCents(reg.totalCents ?? 0)}`,
    `Payment method: ${reg.paymentMethod === 'wire' ? 'wire transfer' : reg.paymentMethod ?? ''}`,
    ...(m.balanceCents > 0 ? [`Payment due by: ${longDate(reg.dueDate ?? '')}`] : []),
    '',
    'Contact:',
    ...[
      contactName(reg), reg.contactJobTitle, reg.contactCompany, ...addressLines(reg),
      reg.contactEmail, reg.contactPhone,
    ].filter(Boolean).map(x => `  ${x}`),
    '',
    'An invoice will be sent to you separately.',
    ...(m.balanceCents > 0 ? ['', howToPay(l)] : []),
    signOff(l.settings),
  ].join('\n'));
}

async function sendAttendeeNote(l: Loaded, a: AttendeeItem, replacing?: AttendeeItem) {
  const { reg } = l;
  await send(l, [a.email], `You are registered: ${l.event.name}`, [
    `Dear ${personName(a) || 'attendee'},`,
    '',
    replacing
      ? `You have been registered in place of ${personName(replacing)} for:`
      : `${contactName(reg)}${reg.contactCompany ? ` (${reg.contactCompany})` : ''} has registered you for:`,
    eventLine(l.event),
    '',
    `Registration number: ${reg.number}`,
    `Attendance: ${a.attendance === 'virtual' ? 'virtual' : 'in person'}`,
    ...(a.badgeName ? [`Badge name: ${a.badgeName}`] : []),
    mealText(l, a),
    '',
    'Payment is handled by the person who registered you.',
    '',
    `You can see your registration after signing in at ${SITE}/login.`,
    ...signInHelp(l.settings),
    signOff(l.settings),
  ].join('\n'));
}

// ── Invoice again ────────────────────────────────────────────────────────────

export async function sendInvoice(registrationId: string) {
  const l = await load(registrationId);
  const m = money(l);
  await send(l, [l.reg.contactEmail ?? ''], `Invoice ${l.reg.number}`, [
    `Dear ${contactName(l.reg)},`,
    '',
    `Please find attached the current invoice for registration ${l.reg.number}:`,
    eventLine(l.event),
    '',
    `Total: ${formatCents(l.reg.totalCents ?? 0)}`,
    ...(m.netPaidCents ? [`Paid: ${formatCents(m.netPaidCents)}`] : []),
    `Balance due: ${formatCents(Math.max(0, m.balanceCents))}`,
    ...(m.balanceCents > 0 ? [`Due by: ${longDate(l.reg.dueDate ?? '')}`, '', howToPay(l)] : []),
    signOff(l.settings),
  ].join('\n'), [await pdf('invoice', l)]);
}

// ── Payment recorded ─────────────────────────────────────────────────────────

export async function sendReceipt(registrationId: string, payment: Payment) {
  const l = await load(registrationId);
  const m = money(l);
  await send(l, [l.reg.contactEmail ?? ''], `Payment received: ${l.reg.number}`, [
    `Dear ${contactName(l.reg)},`,
    '',
    `We have received your payment of ${formatCents(payment.cents)} for ${noun(l.reg)} ${l.reg.number}`,
    `(${l.event.name}). Thank you.`,
    '',
    m.balanceCents > 0
      ? `Balance still due: ${formatCents(m.balanceCents)} by ${longDate(l.reg.dueDate ?? '')}.`
      : `Your ${noun(l.reg)} is now paid in full.`,
    '',
    'Your receipt is attached.',
    signOff(l.settings),
  ].join('\n'), [await pdf('receipt', l)]);
}

// ── Cancellations ────────────────────────────────────────────────────────────

/** Whole registration cancelled: the contact and every attendee who was active. */
export async function sendRegistrationCancelled(registrationId: string, wereActive: AttendeeItem[]) {
  const l = await load(registrationId);
  const m = money(l);
  const sponsor = isSponsor(l.reg);
  const what = sponsor ? 'Sponsorship' : 'Registration';
  await send(l, [l.reg.contactEmail ?? ''], `${what} cancelled: ${l.reg.number}`, [
    `Dear ${contactName(l.reg)},`,
    '',
    `${what} ${l.reg.number} for ${l.event.name} has been cancelled.`,
    '',
    ...(m.balanceCents > 0
      ? [`Amount still due: ${formatCents(m.balanceCents)}. An updated invoice ${sponsor ? 'will be sent to you separately' : 'is attached'}.`, '', howToPay(l)]
      : m.balanceCents < 0
        ? [`A refund of ${formatCents(-m.balanceCents)} is due to you. We will be in touch about it.`]
        : ['Nothing further is owed.']),
    ...changedMind(l.settings, noun(l.reg)),
    signOff(l.settings),
  ].join('\n'), m.balanceCents > 0 && !sponsor ? [await pdf('invoice', l)] : undefined);

  for (const a of wereActive.filter(x => x.email !== l.reg.contactEmail)) {
    await send(l, [a.email], `Registration cancelled: ${l.event.name}`, [
      `Dear ${personName(a) || 'attendee'},`,
      '',
      `Your registration (${l.reg.number}) for ${l.event.name} has been cancelled.`,
      ...changedMind(l.settings),
      signOff(l.settings),
    ].join('\n'));
  }
}

/** One attendee cancelled from a registration that goes on. */
export async function sendAttendeeCancelled(registrationId: string, a: AttendeeItem) {
  const l = await load(registrationId);
  const m = money(l);
  await send(l, [l.reg.contactEmail ?? ''], `Attendee cancelled: ${l.reg.number}`, [
    `Dear ${contactName(l.reg)},`,
    '',
    `${personName(a)} has been cancelled from registration ${l.reg.number} (${l.event.name}).`,
    '',
    'Remaining attendees:',
    attendeeLines(l) || '  (none)',
    '',
    `New total: ${formatCents(l.reg.totalCents ?? 0)}`,
    m.balanceCents > 0 ? `Balance due: ${formatCents(m.balanceCents)} by ${longDate(l.reg.dueDate ?? '')}`
      : m.balanceCents < 0 ? `A refund of ${formatCents(-m.balanceCents)} is due to you. We will be in touch about it.`
      : 'Nothing further is owed.',
    '',
    'An updated invoice is attached.',
    ...changedMind(l.settings),
    signOff(l.settings),
  ].join('\n'), [await pdf('invoice', l)]);

  if (a.email !== l.reg.contactEmail) {
    await send(l, [a.email], `Registration cancelled: ${l.event.name}`, [
      `Dear ${personName(a) || 'attendee'},`,
      '',
      `Your place on registration ${l.reg.number} for ${l.event.name} has been cancelled.`,
      ...changedMind(l.settings),
      signOff(l.settings),
    ].join('\n'));
  }
}

// ── Reinstated ───────────────────────────────────────────────────────────────

/**
 * A cancelled registration (whole) or attendee is active again. The contact
 * gets the updated invoice; each reinstated attendee gets their own note.
 */
export async function sendReactivated(registrationId: string, people: AttendeeItem[], whole: boolean) {
  const l = await load(registrationId);
  const m = money(l);
  await send(l, [l.reg.contactEmail ?? ''], `Registration reinstated: ${l.reg.number}`, [
    `Dear ${contactName(l.reg)},`,
    '',
    whole
      ? `Registration ${l.reg.number} has been reinstated for:`
      : `${people.map(personName).join(', ')} ${people.length > 1 ? 'have' : 'has'} been reinstated on registration ${l.reg.number} for:`,
    eventLine(l.event),
    '',
    'Attendees:',
    attendeeLines(l),
    '',
    `Total: ${formatCents(l.reg.totalCents ?? 0)}`,
    ...(m.netPaidCents ? [`Paid: ${formatCents(m.netPaidCents)}`] : []),
    m.balanceCents > 0
      ? `Balance due: ${formatCents(m.balanceCents)} by ${longDate(l.reg.dueDate ?? '')}`
      : m.balanceCents < 0 ? `A refund of ${formatCents(-m.balanceCents)} is due to you. We will be in touch about it.`
      : 'Nothing further is owed.',
    ...(m.balanceCents > 0 ? ['', howToPay(l)] : []),
    '',
    'An updated invoice is attached.',
    signOff(l.settings),
  ].join('\n'), [await pdf('invoice', l)]);

  for (const a of people.filter(x => x.email !== l.reg.contactEmail)) {
    await send(l, [a.email], `Registration reinstated: ${l.event.name}`, [
      `Dear ${personName(a) || 'attendee'},`,
      '',
      `Your registration (${l.reg.number}) for the event below has been reinstated:`,
      eventLine(l.event),
      '',
      `Attendance: ${a.attendance === 'virtual' ? 'virtual' : 'in person'}`,
      ...(a.badgeName ? [`Badge name: ${a.badgeName}`] : []),
      mealText(l, a),
      '',
      'Payment is handled by the person who registered you.',
      signOff(l.settings),
    ].join('\n'));
  }
}

/** A cancelled sponsorship is active again (no invoice attached). */
export async function sendSponsorReactivated(registrationId: string) {
  const l = await load(registrationId);
  const m = money(l);
  await send(l, [l.reg.contactEmail ?? ''], `Sponsorship reinstated: ${l.reg.number}`, [
    `Dear ${contactName(l.reg)},`,
    '',
    `Your ${l.reg.sponsorLevel || 'sponsorship'} (${l.reg.number}) has been reinstated for:`,
    eventLine(l.event),
    '',
    `Total: ${formatCents(l.reg.totalCents ?? 0)}`,
    ...(m.netPaidCents ? [`Paid: ${formatCents(m.netPaidCents)}`] : []),
    ...(m.balanceCents > 0
      ? [`Balance due: ${formatCents(m.balanceCents)} by ${longDate(l.reg.dueDate ?? '')}`, '', howToPay(l)]
      : m.balanceCents < 0 ? [`A refund of ${formatCents(-m.balanceCents)} is due to you. We will be in touch about it.`]
      : ['Nothing further is owed.']),
    signOff(l.settings),
  ].join('\n'));
}

// ── Replacement ──────────────────────────────────────────────────────────────

export async function sendReplaced(registrationId: string, old: AttendeeItem, next: AttendeeItem) {
  const l = await load(registrationId);
  await send(l, [l.reg.contactEmail ?? ''], `Attendee replaced: ${l.reg.number}`, [
    `Dear ${contactName(l.reg)},`,
    '',
    `On registration ${l.reg.number} (${l.event.name}), ${personName(next)} <${next.email}>`,
    `now attends in place of ${personName(old)}. The price is unchanged.`,
    '',
    'Attendees:',
    attendeeLines(l),
    signOff(l.settings),
  ].join('\n'));

  if (old.email !== l.reg.contactEmail) {
    await send(l, [old.email], `Registration transferred: ${l.event.name}`, [
      `Dear ${personName(old) || 'attendee'},`,
      '',
      `Your place on registration ${l.reg.number} for ${l.event.name} has been`,
      `transferred to ${personName(next)}. You are no longer registered.`,
      signOff(l.settings),
    ].join('\n'));
  }
  if (next.email !== l.reg.contactEmail) await sendAttendeeNote(l, next, old);
}

// ── Reminders ────────────────────────────────────────────────────────────────

export async function sendReminder(l: Loaded, overdue: boolean) {
  const m = money(l);
  await send(l, [l.reg.contactEmail ?? ''],
    overdue ? `Payment overdue: ${l.reg.number}` : `Payment reminder: ${l.reg.number}`, [
    `Dear ${contactName(l.reg)},`,
    '',
    overdue
      ? `Our records show that payment for registration ${l.reg.number} was due on ${longDate(l.reg.dueDate ?? '')}`
      : `A reminder that payment for registration ${l.reg.number} is due on ${longDate(l.reg.dueDate ?? '')}`,
    `(${l.event.name}).`,
    '',
    `Balance due: ${formatCents(m.balanceCents)}`,
    '',
    howToPay(l),
    '',
    'If you have already paid, thank you, and please ignore this message.',
    'The invoice is attached.',
    signOff(l.settings),
  ].join('\n'), [await pdf('invoice', l)]);
}
