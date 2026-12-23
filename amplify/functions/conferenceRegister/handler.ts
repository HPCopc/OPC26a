/**
 * conferenceRegister
 * Handles the public registration form:
 *   conferenceRegistrationInfo   → the open event, its meals and today's price
 *   submitConferenceRegistration → checks, prices and saves a registration,
 *                                  or a sponsorship (input type "sponsor")
 *
 * Prices are always worked out here from the event's price table (never
 * taken from the browser). After saving, each person (contact + attendees)
 * is matched to a site account by email, or an account is created and
 * Cognito emails them an invitation; their profile is marked with the event.
 * Account and email problems never undo a saved registration.
 *
 * Also: conferenceRegistrationAdmin (admin actions, see admin.ts) and the
 * daily payment-reminder run (no AppSync arguments).
 */

import type { AppSyncResolverHandler } from 'aws-lambda';
import { randomUUID } from 'node:crypto';
import {
  parsePrices, parseMeals, parseSettings, periodFor, attendeePriceCents, dueDate,
  type EventSettings,
} from '../../shared/conferenceEvent';
import {
  registrationProblems, registrationNumber, sponsorProblems, sponsorNumber, ENABLED_PAYMENT_METHODS,
  type RegistrationInput, type RegistrationInfo, type RegistrationResult, type PersonInput,
  type AddressInput, type ContactInput, type SponsorInput,
} from '../../shared/registration';
import { T, db, localToday, isAdmin, type Av, type Identity, type EventItem } from './db';
import { blockedDomain, activeAttendeeCount, existingRegistration, ensureAccount } from './people';
import { adminAction, runReminders } from './admin';
import { sendRegisteredEmails } from './notify';

// ── Event lookup ─────────────────────────────────────────────────────────────

async function allEvents(): Promise<EventItem[]> {
  const items: EventItem[] = [];
  let start: Record<string, Av> | undefined;
  do {
    const r = await db.scan(T.event, start);
    items.push(...(r.items as EventItem[]));
    start = r.next;
  } while (start);
  return items;
}

/**
 * The event registration is for: the one asked for, else the next open
 * event (or the latest open one). Admins also get a draft, for testing.
 */
async function pickEvent(eventId: string | undefined, admin: boolean): Promise<EventItem | null> {
  if (eventId) {
    const e = (await db.get(T.event, { eventId })) as EventItem | undefined;
    if (!e) return null;
    if (e.status === 'open' || (admin && e.status === 'draft')) return e;
    return e.status === 'closed' ? e : null;
  }
  const events = await allEvents();
  const today = localToday();
  const byStart = (a: EventItem, b: EventItem) => a.startDate.localeCompare(b.startDate);
  const open = events.filter(e => e.status === 'open').sort(byStart);
  const upcoming = open.find(e => e.endDate >= today);
  if (upcoming) return upcoming;
  if (open.length) return open[open.length - 1];
  if (admin) {
    const drafts = events.filter(e => e.status === 'draft').sort(byStart);
    return drafts.find(e => e.endDate >= today) ?? drafts[drafts.length - 1] ?? null;
  }
  return null;
}

function paymentDueText(s: EventSettings, what = 'registering'): string {
  const days = s.paymentDueDays > 0 ? `within ${s.paymentDueDays} days of ${what}` : `on ${what}`;
  return s.paymentDueBy ? `${days}, and no later than ${s.paymentDueBy}` : days;
}

async function info(eventId: string | undefined, identity: Identity): Promise<RegistrationInfo> {
  const admin = isAdmin(identity);
  const e = await pickEvent(eventId, admin);
  if (!e || e.status === 'closed') {
    return {
      available: false,
      message: e?.status === 'closed' ? 'Registration for this conference is closed.' : 'Registration is not open yet.',
    };
  }
  const settings = parseSettings(e.settings, '');
  const period = periodFor(parsePrices(e.prices), localToday());
  return {
    available: true,
    preview:   e.status === 'draft',
    eventId:   e.eventId,
    name:      e.name,
    startDate: e.startDate,
    endDate:   e.endDate,
    venue:     e.venue ?? '',
    city:      e.city ?? '',
    meals:     parseMeals(e.meals),
    maxGroupSize: settings.maxGroupSize,
    price: period
      ? { singleCents: period.singleCents, groupCents: period.groupCents, virtualCents: period.virtualCents, until: period.to }
      : null,
    paymentMethods: ENABLED_PAYMENT_METHODS,
    paymentDueText: paymentDueText(settings),
    sponsorLevels:  settings.sponsorLevels,
    sponsorDueText: paymentDueText(settings, 'sign-up'),
  };
}

// ── Submit ───────────────────────────────────────────────────────────────────

const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;

function person(v: unknown): PersonInput {
  const p = obj(v);
  return {
    firstName: clean(p.firstName), lastName: clean(p.lastName),
    email: clean(p.email).toLowerCase(), company: clean(p.company),
    jobTitle: clean(p.jobTitle), country: clean(p.country), phone: clean(p.phone),
  };
}
function contactOf(v: unknown): ContactInput {
  const p = obj(v);
  return { ...person(v), address: clean(p.address), city: clean(p.city), state: clean(p.state), zip: clean(p.zip) };
}

/** The contact's columns on a Registration row. */
const contactFields = (c: ContactInput) => ({
  contactFirstName: c.firstName, contactLastName: c.lastName, contactEmail: c.email,
  contactCompany: c.company, contactJobTitle: c.jobTitle, contactPhone: c.phone,
  contactAddress: c.address, contactCity: c.city, contactState: c.state, contactZip: c.zip,
  contactCountry: c.country,
});

function normalize(raw: unknown): RegistrationInput {
  const r = obj(raw);
  const attendees = Array.isArray(r.attendees) ? r.attendees.slice(0, 50) : [];
  return {
    eventId: clean(r.eventId),
    type: (['single', 'group', 'virtual'].includes(r.type as string) ? r.type : '') as RegistrationInput['type'],
    contact: contactOf(r.contact),
    attendees: attendees.map(a => {
      const x = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
      return {
        ...person(x),
        attendance: x.attendance === 'virtual' ? 'virtual' : 'in_person',
        badgeName: clean(x.badgeName),
        meals: Array.isArray(x.meals) ? x.meals.filter((m): m is string => typeof m === 'string') : [],
        dietary: clean(x.dietary),
        accessibility: clean(x.accessibility),
      };
    }),
    paymentMethod: (r.paymentMethod as RegistrationInput['paymentMethod']) ?? 'check',
    agreed: r.agreed === true,
  };
}

const fail = (error: string): RegistrationResult => ({ ok: false, error });

async function submit(rawInput: unknown, identity: Identity): Promise<RegistrationResult> {
  let input: RegistrationInput;
  try {
    const raw = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
    if (obj(raw).type === 'sponsor') return await submitSponsor(obj(raw), identity);
    input = normalize(raw);
  } catch {
    return fail('The registration could not be read. Please try again.');
  }
  const admin = isAdmin(identity);

  const event = await pickEvent(input.eventId, admin);
  if (!event || event.status === 'closed') return fail('Registration for this conference is not open.');
  const preview = event.status === 'draft';

  const settings = parseSettings(event.settings, '');
  const today = localToday();
  const period = periodFor(parsePrices(event.prices), today);
  if (!period) return fail('Registration prices are not available today. Please contact us.');

  // Single and virtual: the contact is the attendee (the address comes with the contact).
  if (input.type !== 'group' && input.attendees[0]) {
    const a = input.attendees[0];
    input.contact = {
      ...input.contact,
      firstName: a.firstName, lastName: a.lastName, email: a.email, company: a.company,
      jobTitle: a.jobTitle, country: a.country, phone: a.phone,
    };
  }

  const problems = registrationProblems(input, settings.maxGroupSize);
  if (problems.length) return fail(problems.join(' '));

  // Company addresses only, as for site sign-up.
  const emails = [...new Set([input.contact.email, ...input.attendees.map(a => a.email)])];
  for (const email of emails) {
    const d = await blockedDomain(email);
    if (d) return fail(`Please use a company email address. Personal addresses (${d}) can't be used: ${email}.`);
  }

  for (const a of input.attendees) {
    const already = await existingRegistration(event.eventId, a.email);
    if (already) return fail(`${a.email} is already registered (${already}). Please contact us to make changes.`);
  }

  if (event.capacity) {
    const taken = await activeAttendeeCount(event.eventId);
    if (taken + input.attendees.length > event.capacity) {
      const left = Math.max(0, event.capacity - taken);
      return fail(left ? `Only ${left} place(s) are left.` : 'The conference is full.');
    }
  }

  // Price each attendee; keep only meals that exist, and none for virtual.
  const mealIds = new Set(parseMeals(event.meals).map(m => m.id));
  const attendees = input.attendees.map(a => ({
    ...a,
    meals: a.attendance === 'virtual' ? [] : a.meals.filter(m => mealIds.has(m)),
    priceCents: attendeePriceCents(period, input.type, a.attendance === 'virtual'),
  }));
  const totalCents = attendees.reduce((s, a) => s + a.priceCents, 0);
  const due = dueDate(settings, today);

  // Next number for this event (atomic counter on the event row).
  const counter = await db.update(T.event, { eventId: event.eventId }, 'ADD regCounter :one', { ':one': 1 }, true);
  const number = registrationNumber(settings.registrationPrefix || 'REG', Number(counter?.regCounter ?? 1));

  const now = new Date().toISOString();
  const registrationId = randomUUID();
  const c = input.contact;

  const registration = {
    id: registrationId, __typename: 'Registration',
    eventId: event.eventId, number, type: input.type, status: 'active',
    ...contactFields(c),
    submittedByUserId: identity?.sub ?? undefined,
    paymentMethod: input.paymentMethod, paymentStatus: 'pending', currency: 'USD',
    totalCents, amountPaidCents: 0, refundedCents: 0,
    priceDate: today, dueDate: due,
    priceDetails: JSON.stringify({ period, type: input.type }),
    isTest: preview,
    history: JSON.stringify([{ at: now, by: identity?.sub ? `user:${identity.sub}` : 'registrant', action: 'Registered' }]),
    createdAt: now, updatedAt: now,
  };

  const attendeeItems = attendees.map(a => ({
    id: randomUUID(), __typename: 'Attendee',
    registrationId, eventId: event.eventId, number,
    firstName: a.firstName, lastName: a.lastName, email: a.email,
    company: a.company, jobTitle: a.jobTitle, country: a.country, phone: a.phone,
    attendance: a.attendance, badgeName: a.badgeName, meals: JSON.stringify(a.meals),
    dietary: a.dietary, accessibility: a.accessibility,
    priceCents: a.priceCents, status: 'active', isContact: a.email === c.email,
    checkedIn: false,
    createdAt: now, updatedAt: now,
  }));

  await db.transactPut([
    { TableName: T.reg, Item: registration },
    ...attendeeItems.map(item => ({ TableName: T.attendee, Item: item })),
  ]);
  console.log(`REGISTERED number=${number} event=${event.eventId} attendees=${attendeeItems.length} total=${totalCents}${preview ? ' (test)' : ''}`);

  // Accounts: best effort, after the registration is safely saved.
  const people = new Map<string, PersonInput & Partial<AddressInput>>();
  for (const a of attendees) people.set(a.email, a);
  people.set(c.email, c);   // the contact also has the address
  for (const [email, person] of people) {
    try {
      const sub = await ensureAccount(person, event.eventId);
      if (!sub) continue;
      if (email === c.email) {
        await db.update(T.reg, { id: registrationId }, 'SET contactUserId = :u', { ':u': sub });
      }
      for (const item of attendeeItems.filter(i => i.email === email)) {
        await db.update(T.attendee, { id: item.id }, 'SET userId = :u', { ':u': sub });
      }
    } catch (err) {
      console.error(`ACCOUNT_LINK_FAILED number=${number} email=${email}`, err);
    }
  }

  // Confirmation + invoice to the contact, a note to each attendee.
  try {
    await sendRegisteredEmails(registrationId);
  } catch (err) {
    console.error(`REGISTERED_EMAIL_FAILED number=${number}`, err);
  }

  return {
    ok: true, number, totalCents, dueDate: due, paymentMethod: input.paymentMethod,
    attendeeCount: attendeeItems.length, preview,
    checkPayableTo: settings.checkPayableTo,
    checkMailingAddress: settings.checkMailingAddress,
    wireInstructions: settings.wireInstructions,
  };
}

// ── Sponsorship ──────────────────────────────────────────────────────────────

/**
 * Saves a sponsorship as a Registration row of type "sponsor" with no
 * attendees and its own numbers (OPC27-S001). No site account is made. The
 * contact gets a confirmation; the office sends the invoice by hand.
 */
async function submitSponsor(r: Record<string, unknown>, identity: Identity): Promise<RegistrationResult> {
  const input: SponsorInput = {
    eventId: clean(r.eventId), type: 'sponsor', levelId: clean(r.levelId),
    contact: contactOf(r.contact),
    paymentMethod: (r.paymentMethod as SponsorInput['paymentMethod']) ?? 'check',
  };
  const event = await pickEvent(input.eventId, isAdmin(identity));
  if (!event || event.status === 'closed') return fail('Sponsorship sign-up for this conference is not open.');
  const preview = event.status === 'draft';
  const settings = parseSettings(event.settings, '');

  const problems = sponsorProblems(input, settings.sponsorLevels);
  if (problems.length) return fail(problems.join(' '));
  const c = input.contact;
  const blocked = await blockedDomain(c.email);
  if (blocked) return fail(`Please use a company email address. Personal addresses (${blocked}) can't be used: ${c.email}.`);

  const level = settings.sponsorLevels.find(l => l.id === input.levelId)!;
  const today = localToday();
  const due = dueDate(settings, today);
  const counter = await db.update(T.event, { eventId: event.eventId }, 'ADD sponsorCounter :one', { ':one': 1 }, true);
  const number = sponsorNumber(settings.registrationPrefix || 'REG', Number(counter?.sponsorCounter ?? 1));

  const now = new Date().toISOString();
  const id = randomUUID();
  await db.transactPut([{ TableName: T.reg, Item: {
    id, __typename: 'Registration',
    eventId: event.eventId, number, type: 'sponsor', status: 'active',
    sponsorLevel: level.name, sponsorPriceCents: level.cents,
    ...contactFields(c),
    submittedByUserId: identity?.sub ?? undefined,
    paymentMethod: input.paymentMethod, paymentStatus: 'pending', currency: 'USD',
    totalCents: level.cents, amountPaidCents: 0, refundedCents: 0,
    priceDate: today, dueDate: due,
    isTest: preview,
    history: JSON.stringify([{ at: now, by: identity?.sub ? `user:${identity.sub}` : 'sponsor', action: `Signed up: ${level.name}` }]),
    createdAt: now, updatedAt: now,
  } }]);
  console.log(`SPONSOR number=${number} event=${event.eventId} level=${level.id} total=${level.cents}${preview ? ' (test)' : ''}`);

  try {
    await sendRegisteredEmails(id);
  } catch (err) {
    console.error(`REGISTERED_EMAIL_FAILED number=${number}`, err);
  }

  return {
    ok: true, number, totalCents: level.cents, dueDate: due, paymentMethod: input.paymentMethod,
    attendeeCount: 0, sponsorLevel: level.name, preview,
    checkPayableTo: settings.checkPayableTo,
    checkMailingAddress: settings.checkMailingAddress,
    wireInstructions: settings.wireInstructions,
  };
}

// ── Entry ────────────────────────────────────────────────────────────────────

export const handler: AppSyncResolverHandler<Record<string, unknown>, unknown> = async (event) => {
  // The daily schedule invokes the function without AppSync arguments.
  if (!(event as { arguments?: unknown }).arguments) {
    return await runReminders();
  }
  const identity = event.identity as Identity;
  // Amplify Gen2 passes the operation name at the top level (event.fieldName);
  // plain AppSync resolvers put it under event.info. Accept either, and fall
  // back to the arguments (only the submit mutation sends "input").
  const loose = event as unknown as { fieldName?: string; info?: { fieldName?: string } };
  const args = (event.arguments ?? {}) as Record<string, unknown>;
  const fieldName = loose.info?.fieldName ?? loose.fieldName
    ?? ('action' in args ? 'conferenceRegistrationAdmin'
      : 'input' in args ? 'submitConferenceRegistration' : 'conferenceRegistrationInfo');
  try {
    switch (fieldName) {
      case 'conferenceRegistrationInfo':
        return await info(args.eventId as string | undefined, identity);
      case 'submitConferenceRegistration':
        return await submit(args.input, identity);
      case 'conferenceRegistrationAdmin':
        if (!isAdmin(identity)) return { ok: false, error: 'Admins only.' };
        return await adminAction(String(args.action ?? ''), args.input, identity);
      default:
        throw new Error(`Unknown field ${fieldName}`);
    }
  } catch (err) {
    console.error('REGISTRATION_ERROR', err);
    if (fieldName === 'conferenceRegistrationAdmin') {
      return { ok: false, error: `The action failed: ${(err as Error).message}` };
    }
    if (fieldName === 'submitConferenceRegistration') {
      return fail('Something went wrong saving your registration. Please try again, or contact us.');
    }
    return { available: false, message: 'Registration is temporarily unavailable. Please try again shortly.' };
  }
};
