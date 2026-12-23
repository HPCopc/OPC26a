/**
 * admin.ts
 * Admin actions on registrations (conferenceRegistrationAdmin mutation) and
 * the daily payment-reminder run. Rows are never deleted (except test
 * registrations): they are marked cancelled/replaced, and every change is
 * added to the registration's history.
 */

import { randomUUID } from 'node:crypto';
import { parseMeals, parseSettings } from '../../shared/conferenceEvent';
import { isEmail, paymentSummary, SINGLE_MAX, type Payment, type PersonInput } from '../../shared/registration';
import {
  T, db, localToday, attendeesOf, isSponsor, parseList,
  type AttendeeItem, type EventItem, type Identity, type Item, type RegistrationItem, type Av,
} from './db';
import { activeAttendeeCount, blockedDomain, ensureAccount, existingRegistration } from './people';
import {
  load, sendAttendeeCancelled, sendInvoice, sendReceipt, sendReactivated, sendRegisteredEmails,
  sendRegistrationCancelled, sendReminder, sendReplaced, sendSponsorReactivated,
} from './notify';
import { buildPdf, personName } from './pdf';

type Result = { ok: true; [k: string]: unknown } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

const NO_SPONSOR_INVOICE = 'Sponsor invoices are sent by hand, not from here.';

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isYmd = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const cents = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

function who(identity: Identity): string {
  const c = identity?.claims ?? {};
  return String(c.email ?? identity?.username ?? identity?.sub ?? 'admin');
}

async function getReg(id: unknown): Promise<RegistrationItem> {
  const reg = (await db.get(T.reg, { id: str(id, 100) })) as RegistrationItem | undefined;
  if (!reg) throw new Error('Registration not found.');
  return reg;
}
async function getAttendee(id: unknown): Promise<AttendeeItem> {
  const a = (await db.get(T.attendee, { id: str(id, 100) })) as AttendeeItem | undefined;
  if (!a) throw new Error('Attendee not found.');
  return a;
}

/** Appends to history and sets fields on the registration. */
async function saveReg(reg: RegistrationItem, by: string, action: string, fields: Item = {}) {
  const now = new Date().toISOString();
  const history = parseList<Item>(reg.history);
  history.push({ at: now, by, action });
  await db.set(T.reg, { id: reg.id }, { ...fields, history: JSON.stringify(history), updatedAt: now });
}

/** Payment fields worked out from the payments list. */
function paymentFields(totalCents: number, payments: Payment[]): Item {
  const m = paymentSummary(totalCents, payments);
  const lastPay = [...payments].filter(p => p.kind === 'payment').sort((a, b) => a.date.localeCompare(b.date)).pop();
  return {
    payments: JSON.stringify(payments),
    amountPaidCents: m.paidCents,
    refundedCents: m.refundedCents,
    paymentStatus: m.status,
    paidDate: m.status === 'paid' ? lastPay?.date ?? null : null,
    paymentReference: lastPay?.reference ?? null,
  };
}

/**
 * Problems with making these cancelled attendees active again: someone has
 * registered again elsewhere in the meantime, or the event is full.
 */
async function reactivationProblem(eventId: string, people: AttendeeItem[]): Promise<string | null> {
  for (const a of people) {
    const other = await existingRegistration(eventId, a.email);
    if (other) return `${personName(a)} <${a.email}> is already registered again (${other}). Cancel that one first, or leave this one cancelled.`;
  }
  const event = (await db.get(T.event, { eventId })) as EventItem | undefined;
  if (event?.capacity) {
    const taken = await activeAttendeeCount(eventId);
    if (taken + people.length > event.capacity) {
      return `The event is full (${taken} of ${event.capacity} places taken); ${people.length} more can't be added. Raise the capacity first if you want to allow it.`;
    }
  }
  return null;
}

/** No amount given: use the default. Otherwise whole cents, or null if invalid. */
const totalOr = (v: unknown, fallback: number): number | null =>
  v === undefined || v === null || v === '' ? fallback : cents(v);

/** Runs an email step; a failed email never undoes the saved change. */
async function tryEmail(what: string, fn: () => Promise<void>): Promise<string | null> {
  try { await fn(); return null; } catch (err) {
    console.error(`EMAIL_FAILED ${what}`, err);
    return `Saved, but the email could not be sent (${(err as Error).message}).`;
  }
}

// ── Actions ──────────────────────────────────────────────────────────────────

export async function adminAction(action: string, rawInput: unknown, identity: Identity): Promise<Result> {
  let input: Record<string, unknown>;
  try {
    const v = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
    input = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  } catch {
    return fail('The request could not be read.');
  }
  const by = who(identity);
  const notify = input.notify !== false;

  switch (action) {
    // Invoice or receipt PDF, for download.
    case 'pdf': {
      const l = await load(str(input.registrationId, 100));
      const kind = input.kind === 'receipt' ? 'receipt' : 'invoice';
      if (kind === 'invoice' && isSponsor(l.reg)) return fail(NO_SPONSOR_INVOICE);
      const bytes = await buildPdf(kind, l.reg, l.attendees, l.event);
      return {
        ok: true,
        filename: `${kind === 'invoice' ? 'Invoice' : 'Receipt'}-${l.reg.number}.pdf`,
        base64: Buffer.from(bytes).toString('base64'),
      };
    }

    case 'recordPayment':
    case 'recordRefund': {
      const reg = await getReg(input.registrationId);
      const amount = cents(input.cents);
      const date = str(input.date, 10);
      if (!amount) return fail('Enter an amount above zero.');
      if (!isYmd(date)) return fail('Enter the date.');
      const p: Payment = {
        id: randomUUID(),
        kind: action === 'recordRefund' ? 'refund' : 'payment',
        date, cents: amount,
        method: str(input.method, 40) || reg.paymentMethod || 'check',
        reference: str(input.reference, 200),
        at: new Date().toISOString(), by,
      };
      const payments = [...parseList<Payment>(reg.payments), p];
      await saveReg(reg, by,
        `${p.kind === 'refund' ? 'Refund' : 'Payment'} recorded: $${(amount / 100).toFixed(2)} by ${p.method}${p.reference ? ` (${p.reference})` : ''} on ${date}`,
        paymentFields(reg.totalCents ?? 0, payments));
      const warn = p.kind === 'payment' && notify
        ? await tryEmail(`receipt ${reg.number}`, () => sendReceipt(reg.id, p))
        : null;
      return { ok: true, warning: warn };
    }

    case 'removePayment': {
      const reg = await getReg(input.registrationId);
      const list = parseList<Payment>(reg.payments);
      const gone = list.find(p => p.id === input.paymentId);
      if (!gone) return fail('That payment was not found.');
      await saveReg(reg, by,
        `${gone.kind === 'refund' ? 'Refund' : 'Payment'} removed: $${(gone.cents / 100).toFixed(2)} on ${gone.date}`,
        paymentFields(reg.totalCents ?? 0, list.filter(p => p.id !== gone.id)));
      return { ok: true };
    }

    case 'cancelRegistration': {
      const reg = await getReg(input.registrationId);
      if (reg.status === 'cancelled') return fail('This registration is already cancelled.');
      const newTotal = cents(input.newTotalCents);
      if (newTotal === null) return fail('Enter the amount still owed (0 for none).');
      const attendees = await attendeesOf(reg.id);
      const active = attendees.filter(a => a.status === 'active');
      const now = new Date().toISOString();
      for (const a of active) {
        await db.set(T.attendee, { id: a.id }, { status: 'cancelled', cancelledWithRegistration: true, updatedAt: now });
      }
      await saveReg(reg, by,
        `${isSponsor(reg) ? 'Sponsorship' : 'Registration'} cancelled (amount owed now $${(newTotal / 100).toFixed(2)})${str(input.reason) ? `: ${str(input.reason)}` : ''}`,
        { status: 'cancelled', totalCents: newTotal, ...paymentFields(newTotal, parseList<Payment>(reg.payments)) });
      const warn = notify ? await tryEmail(`cancel ${reg.number}`, () => sendRegistrationCancelled(reg.id, active)) : null;
      return { ok: true, warning: warn };
    }

    case 'cancelAttendee': {
      const a = await getAttendee(input.attendeeId);
      if (a.status !== 'active') return fail('This attendee is not active.');
      const reg = await getReg(a.registrationId);
      const others = (await attendeesOf(reg.id)).filter(x => x.status === 'active' && x.id !== a.id);
      if (!others.length) return fail('This is the last attendee: cancel the whole registration instead.');
      const newTotal = cents(input.newTotalCents);
      if (newTotal === null) return fail('Enter the new total.');
      const now = new Date().toISOString();
      await db.set(T.attendee, { id: a.id }, { status: 'cancelled', cancelledWithRegistration: false, updatedAt: now });
      await saveReg(reg, by,
        `Attendee cancelled: ${personName(a)} <${a.email}> (total now $${(newTotal / 100).toFixed(2)})${str(input.reason) ? `: ${str(input.reason)}` : ''}`,
        { totalCents: newTotal, ...paymentFields(newTotal, parseList<Payment>(reg.payments)) });
      const warn = notify ? await tryEmail(`cancel attendee ${reg.number}`, () => sendAttendeeCancelled(reg.id, a)) : null;
      return { ok: true, warning: warn };
    }

    // A cancelled registration back to active, same number, with the
    // attendees who were cancelled along with it.
    case 'reactivateRegistration': {
      const reg = await getReg(input.registrationId);
      if (reg.status !== 'cancelled') return fail('This registration is not cancelled.');
      if (isSponsor(reg)) {
        const total = totalOr(input.newTotalCents, reg.sponsorPriceCents ?? 0);
        if (total === null) return fail('Enter the new total.');
        await saveReg(reg, by,
          `Sponsorship reinstated (total now $${(total / 100).toFixed(2)})${str(input.reason) ? `: ${str(input.reason)}` : ''}`,
          { status: 'active', totalCents: total, ...paymentFields(total, parseList<Payment>(reg.payments)) });
        const warn = notify ? await tryEmail(`reinstate ${reg.number}`, () => sendSponsorReactivated(reg.id)) : null;
        return { ok: true, warning: warn };
      }
      const cancelled = (await attendeesOf(reg.id)).filter(a => a.status === 'cancelled');
      const flagged = cancelled.filter(a => a.cancelledWithRegistration === true);
      const people = flagged.length ? flagged : cancelled;
      if (!people.length) return fail('There are no cancelled attendees to reinstate.');
      const problem = await reactivationProblem(reg.eventId, people);
      if (problem) return fail(problem);
      const newTotal = totalOr(input.newTotalCents, people.reduce((t, a) => t + (a.priceCents ?? 0), 0));
      if (newTotal === null) return fail('Enter the new total.');
      const now = new Date().toISOString();
      for (const a of people) {
        await db.set(T.attendee, { id: a.id }, { status: 'active', cancelledWithRegistration: false, updatedAt: now });
      }
      await saveReg(reg, by,
        `Registration reinstated with ${people.length} attendee${people.length > 1 ? 's' : ''} (total now $${(newTotal / 100).toFixed(2)})${str(input.reason) ? `: ${str(input.reason)}` : ''}`,
        { status: 'active', totalCents: newTotal, remindersSent: '[]', ...paymentFields(newTotal, parseList<Payment>(reg.payments)) });
      const warn = notify ? await tryEmail(`reinstate ${reg.number}`, () => sendReactivated(reg.id, people, true)) : null;
      return { ok: true, warning: warn };
    }

    // One cancelled attendee back onto a registration that is still active.
    case 'reactivateAttendee': {
      const a = await getAttendee(input.attendeeId);
      if (a.status !== 'cancelled') return fail('This attendee is not cancelled.');
      const reg = await getReg(a.registrationId);
      if (reg.status === 'cancelled') return fail('The whole registration is cancelled: reinstate the registration instead.');
      const activeNow = (await attendeesOf(reg.id)).filter(x => x.status === 'active').length;
      const event = (await db.get(T.event, { eventId: reg.eventId })) as EventItem | undefined;
      const max = reg.type === 'group' ? parseSettings(event?.settings, '').maxGroupSize : SINGLE_MAX;
      if (activeNow + 1 > max) return fail(`This registration already has ${activeNow} attendees; the most allowed is ${max}.`);
      const problem = await reactivationProblem(reg.eventId, [a]);
      if (problem) return fail(problem);
      const newTotal = totalOr(input.newTotalCents, (reg.totalCents ?? 0) + (a.priceCents ?? 0));
      if (newTotal === null) return fail('Enter the new total.');
      await db.set(T.attendee, { id: a.id }, { status: 'active', cancelledWithRegistration: false, updatedAt: new Date().toISOString() });
      await saveReg(reg, by,
        `Attendee reinstated: ${personName(a)} <${a.email}> (total now $${(newTotal / 100).toFixed(2)})${str(input.reason) ? `: ${str(input.reason)}` : ''}`,
        { totalCents: newTotal, ...paymentFields(newTotal, parseList<Payment>(reg.payments)) });
      const warn = notify ? await tryEmail(`reinstate attendee ${reg.number}`, () => sendReactivated(reg.id, [a], false)) : null;
      return { ok: true, warning: warn };
    }

    case 'replaceAttendee': {
      const old = await getAttendee(input.attendeeId);
      if (old.status !== 'active') return fail('Only an active attendee can be replaced.');
      const reg = await getReg(old.registrationId);
      const p = (input.person && typeof input.person === 'object' ? input.person : {}) as Record<string, unknown>;
      const person: PersonInput = {
        firstName: str(p.firstName, 200), lastName: str(p.lastName, 200),
        email: str(p.email, 200).toLowerCase(), company: str(p.company, 200) || old.company || '',
        jobTitle: str(p.jobTitle, 200), country: str(p.country, 200) || old.country || '', phone: str(p.phone, 200),
      };
      if (!person.firstName || !person.lastName) return fail('Enter the new attendee\'s name.');
      if (!isEmail(person.email)) return fail('Enter a valid email address.');
      if (person.email === old.email) return fail('That is the same person. Use Edit to change their details.');
      const blocked = await blockedDomain(person.email);
      if (blocked) return fail(`Personal addresses (${blocked}) can't be used.`);
      const already = await existingRegistration(reg.eventId, person.email);
      if (already) return fail(`${person.email} is already registered (${already}).`);

      const event = (await db.get(T.event, { eventId: reg.eventId })) as EventItem | undefined;
      const mealIds = parseMeals(event?.meals).map(m => m.id);
      const now = new Date().toISOString();
      const next: AttendeeItem & Item = {
        id: randomUUID(), __typename: 'Attendee',
        registrationId: reg.id, eventId: reg.eventId, number: reg.number,
        ...person,
        attendance: old.attendance, badgeName: str(p.badgeName, 200),
        meals: old.attendance === 'virtual' ? '[]' : JSON.stringify(mealIds),
        dietary: str(p.dietary), accessibility: str(p.accessibility),
        priceCents: old.priceCents ?? 0, status: 'active', isContact: person.email === reg.contactEmail,
        checkedIn: false, createdAt: now, updatedAt: now,
      };
      await db.put(T.attendee, next, 'attribute_not_exists(id)');
      await db.set(T.attendee, { id: old.id }, { status: 'replaced', replacedBy: next.id, updatedAt: now });
      await saveReg(reg, by, `Attendee replaced: ${personName(old)} <${old.email}> by ${personName(next)} <${next.email}>`);
      try {
        const sub = await ensureAccount(person, reg.eventId);
        if (sub) await db.set(T.attendee, { id: next.id }, { userId: sub });
      } catch (err) {
        console.error(`ACCOUNT_LINK_FAILED number=${reg.number} email=${person.email}`, err);
      }
      const warn = notify ? await tryEmail(`replace ${reg.number}`, () => sendReplaced(reg.id, old, next)) : null;
      return { ok: true, warning: warn };
    }

    case 'updateAttendee': {
      const a = await getAttendee(input.attendeeId);
      const f = (input.fields && typeof input.fields === 'object' ? input.fields : {}) as Record<string, unknown>;
      const fields: Item = {};
      for (const k of ['firstName', 'lastName', 'company', 'jobTitle', 'country', 'phone', 'badgeName', 'dietary', 'accessibility']) {
        if (k in f) fields[k] = str(f[k]);
      }
      if ('meals' in f && Array.isArray(f.meals)) {
        fields.meals = a.attendance === 'virtual' ? '[]' : JSON.stringify(f.meals.filter(m => typeof m === 'string'));
      }
      if ('checkedIn' in f) fields.checkedIn = f.checkedIn === true;
      if (fields.firstName === '' || fields.lastName === '') return fail('Name can\'t be empty.');
      const changed = Object.keys(fields).filter(k => String((a as Item)[k] ?? '') !== String(fields[k]));
      if (!changed.length) return { ok: true };
      await db.set(T.attendee, { id: a.id }, { ...fields, updatedAt: new Date().toISOString() });
      const reg = await getReg(a.registrationId);
      await saveReg(reg, by, `Attendee ${personName(a)} edited: ${changed.join(', ')}`);
      return { ok: true };
    }

    case 'updateRegistration': {
      const reg = await getReg(input.registrationId);
      const f = (input.fields && typeof input.fields === 'object' ? input.fields : {}) as Record<string, unknown>;
      const fields: Item = {};
      for (const k of ['contactFirstName', 'contactLastName', 'contactCompany', 'contactJobTitle', 'contactAddress', 'contactCity', 'contactState', 'contactZip', 'contactCountry', 'contactPhone', 'notes']) {
        if (k in f) fields[k] = str(f[k], k === 'notes' ? 5000 : 200);
      }
      if ('contactEmail' in f) {
        const e = str(f.contactEmail, 200).toLowerCase();
        if (!isEmail(e)) return fail('Enter a valid contact email.');
        fields.contactEmail = e;
      }
      if ('dueDate' in f) {
        const d = str(f.dueDate, 10);
        if (!isYmd(d)) return fail('Enter a valid due date.');
        fields.dueDate = d;
      }
      if ('paymentMethod' in f && ['check', 'wire', 'card'].includes(String(f.paymentMethod))) fields.paymentMethod = f.paymentMethod;
      if ('isTest' in f) fields.isTest = f.isTest === true;
      if ('totalCents' in f) {
        const t = cents(f.totalCents);
        if (t === null) return fail('Enter a valid total.');
        Object.assign(fields, { totalCents: t, ...paymentFields(t, parseList<Payment>(reg.payments)) });
      }
      const changed = Object.keys(fields).filter(k => k !== 'payments' && String((reg as Item)[k] ?? '') !== String(fields[k]));
      if (!changed.length) return { ok: true };
      const label = changed.map(k => (k === 'totalCents' ? `total → $${((fields.totalCents as number) / 100).toFixed(2)}`
        : k === 'isTest' ? (fields.isTest ? 'marked as test' : 'marked as real') : k)).join(', ');
      await saveReg(reg, by, `Registration edited: ${label}`, fields);
      return { ok: true };
    }

    case 'resendInvoice': {
      const reg = await getReg(input.registrationId);
      if (isSponsor(reg)) return fail(NO_SPONSOR_INVOICE);
      await sendInvoice(reg.id);
      await saveReg(reg, by, 'Invoice emailed to contact');
      return { ok: true };
    }

    case 'resendConfirmation': {
      const reg = await getReg(input.registrationId);
      await sendRegisteredEmails(reg.id);
      await saveReg(reg, by, 'Confirmation emails sent again');
      return { ok: true };
    }

    // Test registrations only: removed for good (rows and all).
    case 'deleteTest': {
      const reg = await getReg(input.registrationId);
      if (!reg.isTest) return fail('Only test registrations can be deleted. Mark it as a test first.');
      for (const a of await attendeesOf(reg.id)) await db.delete(T.attendee, { id: a.id });
      await db.delete(T.reg, { id: reg.id });
      console.log(`TEST_DELETED number=${reg.number} by=${by}`);
      return { ok: true };
    }

    case 'runReminders': {
      const r = await runReminders(input.dryRun !== false);
      return { ok: true, ...r };
    }

    default:
      return fail(`Unknown action "${action}".`);
  }
}

// ── Payment reminders (daily) ────────────────────────────────────────────────

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Which reminder a registration should get today, if any. */
export function reminderDue(reg: RegistrationItem, today: string): string | null {
  const due = reg.dueDate ?? '';
  if (!isYmd(due)) return null;
  const sent = new Set(parseList<string>(reg.remindersSent));
  if (today < due) {
    // A week before, unless they registered close to the due date.
    const registered = reg.priceDate ?? today;
    if (today >= addDays(due, -7) && daysBetween(registered, due) > 10 && !sent.has('upcoming')) return 'upcoming';
    return null;
  }
  if (today === due) return null;
  // The day after it falls due, then every 14 days.
  const key = `overdue-${Math.floor((daysBetween(due, today) - 1) / 14)}`;
  return sent.has(key) ? null : key;
}

/** Sends due reminders for every open event; dryRun lists them without sending. */
export async function runReminders(dryRun = false) {
  const today = localToday();
  const events: EventItem[] = [];
  let start: Record<string, Av> | undefined;
  do {
    const r = await db.scan(T.event, start);
    events.push(...(r.items as EventItem[]));
    start = r.next;
  } while (start);

  const planned: { number: string; email: string; reminder: string }[] = [];
  let sent = 0;
  for (const e of events.filter(x => x.status === 'open' && x.endDate >= today)) {
    const regs = (await db.queryAll({
      TableName: T.reg,
      IndexName: 'registrationsByEventId',
      KeyConditionExpression: 'eventId = :e',
      ExpressionAttributeValues: { ':e': e.eventId },
    })) as RegistrationItem[];

    for (const reg of regs) {
      if (reg.status === 'cancelled' || reg.isTest) continue;
      if (isSponsor(reg)) continue;   // invoiced by hand, so the office follows up
      const m = paymentSummary(reg.totalCents ?? 0, parseList<Payment>(reg.payments));
      if (m.balanceCents <= 0) continue;
      const key = reminderDue(reg, today);
      if (!key) continue;
      planned.push({ number: reg.number, email: reg.contactEmail ?? '', reminder: key });
      if (dryRun) continue;
      try {
        await sendReminder(await load(reg.id), key !== 'upcoming');
        const list = [...parseList<string>(reg.remindersSent), key];
        await saveReg(reg, 'system', key === 'upcoming' ? 'Payment reminder emailed' : 'Overdue payment reminder emailed',
          { remindersSent: JSON.stringify(list) });
        sent++;
      } catch (err) {
        console.error(`REMINDER_FAILED number=${reg.number}`, err);
      }
    }
  }
  console.log(`REMINDERS today=${today} due=${planned.length} sent=${sent}${dryRun ? ' (dry run)' : ''}`);
  return { today, dryRun, planned, sent };
}
