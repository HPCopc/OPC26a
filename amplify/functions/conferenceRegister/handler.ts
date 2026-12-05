/**
 * conferenceRegister
 * Handles the public registration form:
 *   conferenceRegistrationInfo   → the open event, its meals and today's price
 *   submitConferenceRegistration → checks, prices and saves a registration
 *
 * Prices are always worked out here from the event's price table (never
 * taken from the browser). After saving, each person (contact + attendees)
 * is matched to a site account by email, or an account is created and
 * Cognito emails them an invitation; their profile is marked with the event.
 * Account problems never undo a saved registration.
 */

import type { AppSyncResolverHandler } from 'aws-lambda';
import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand,
  TransactWriteCommand, UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  CognitoIdentityProviderClient, ListUsersCommand, AdminCreateUserCommand,
  type AttributeType,
} from '@aws-sdk/client-cognito-identity-provider';
import { isDisposableEmailDomain } from 'disposable-email-domains-js';
import {
  parsePrices, parseMeals, parseSettings, periodFor, attendeePriceCents, dueDate,
  type EventSettings,
} from '../../shared/conferenceEvent';
import {
  registrationProblems, registrationNumber, ENABLED_PAYMENT_METHODS,
  type RegistrationInput, type RegistrationInfo, type RegistrationResult, type PersonInput,
} from '../../shared/registration';
import { domainCandidates, isDefaultBlocked } from '../../shared/blockedEmailDomains';

const T = {
  event:     process.env.TABLE_CONFERENCE_EVENT!,
  reg:       process.env.TABLE_REGISTRATION!,
  attendee:  process.env.TABLE_ATTENDEE!,
  profile:   process.env.TABLE_USER_PROFILE!,
  blocked:   process.env.TABLE_BLOCKED_EMAIL_DOMAIN!,
};
const USER_POOL_ID = process.env.COGNITO_USER_POOL_ID!;

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});
const cognito = new CognitoIdentityProviderClient({});

// The conference is in Houston: prices and due dates follow Central time.
const localToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());

type Identity = { sub?: string; groups?: string[] | null; claims?: Record<string, unknown> } | null | undefined;

function isAdmin(identity: Identity): boolean {
  const groups = identity?.groups ?? (identity?.claims?.['cognito:groups'] as string[] | undefined) ?? [];
  return Array.isArray(groups) && groups.includes('ADMINS');
}

type EventItem = {
  eventId: string; name: string; startDate: string; endDate: string;
  venue?: string; city?: string; status?: string; capacity?: number | null;
  prices?: string; meals?: string; settings?: string;
};

// ── Event lookup ─────────────────────────────────────────────────────────────

async function allEvents(): Promise<EventItem[]> {
  const items: EventItem[] = [];
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const r = await db.send(new ScanCommand({ TableName: T.event, ExclusiveStartKey }));
    items.push(...((r.Items ?? []) as EventItem[]));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

/**
 * The event registration is for: the one asked for, else the next open
 * event (or the latest open one). Admins also get a draft, for testing.
 */
async function pickEvent(eventId: string | undefined, admin: boolean): Promise<EventItem | null> {
  if (eventId) {
    const r = await db.send(new GetCommand({ TableName: T.event, Key: { eventId } }));
    const e = r.Item as EventItem | undefined;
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

function paymentDueText(s: EventSettings): string {
  const days = s.paymentDueDays > 0 ? `within ${s.paymentDueDays} days of registering` : 'on registering';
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
  };
}

// ── Email domain rules (same as sign-up) ─────────────────────────────────────

const EXTRA_BLOCKED = new Set(['tempmail.com', 'throwaway.email']);

async function blockedDomain(email: string): Promise<string | null> {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  if (!domain) return domain;
  if (EXTRA_BLOCKED.has(domain) || isDisposableEmailDomain(domain)) return domain;
  try {
    const hits = await Promise.all(domainCandidates(domain).map(d =>
      db.send(new GetCommand({ TableName: T.blocked, Key: { domain: d } }))));
    return hits.some(h => h.Item) ? domain : null;
  } catch (err) {
    console.error(`BLOCKLIST_LOOKUP_FAILED domain=${domain}`, err);
    return isDefaultBlocked(domain) ? domain : null;
  }
}

// ── Capacity and duplicates ──────────────────────────────────────────────────

async function activeAttendeeCount(eventId: string): Promise<number> {
  let count = 0;
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const r = await db.send(new QueryCommand({
      TableName: T.attendee,
      IndexName: 'attendeesByEventId',
      KeyConditionExpression: 'eventId = :e',
      FilterExpression: '#s = :active',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: { ':e': eventId, ':active': 'active' },
      Select: 'COUNT',
      ExclusiveStartKey,
    }));
    count += r.Count ?? 0;
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return count;
}

/** The registration number an email is already actively registered under, if any. */
async function existingRegistration(eventId: string, email: string): Promise<string | null> {
  const r = await db.send(new QueryCommand({
    TableName: T.attendee,
    IndexName: 'attendeesByEmail',
    KeyConditionExpression: 'email = :m',
    FilterExpression: 'eventId = :e AND #s = :active',
    ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: { ':m': email, ':e': eventId, ':active': 'active' },
  }));
  const hit = r.Items?.[0] as { number?: string } | undefined;
  return hit ? hit.number ?? 'an earlier registration' : null;
}

// ── Accounts ─────────────────────────────────────────────────────────────────

const attr = (attrs: AttributeType[] | undefined, name: string) =>
  attrs?.find(a => a.Name === name)?.Value;

async function findUserSub(email: string): Promise<string | null> {
  const r = await cognito.send(new ListUsersCommand({
    UserPoolId: USER_POOL_ID, Filter: `email = "${email}"`, Limit: 1,
  }));
  return attr(r.Users?.[0]?.Attributes, 'sub') ?? null;
}

/** The person's account (found or created) with the event added to their profile. */
async function ensureAccount(p: PersonInput, eventId: string): Promise<string | null> {
  const email = p.email.trim().toLowerCase();
  let sub = await findUserSub(email);
  let created = false;

  if (!sub) {
    try {
      const r = await cognito.send(new AdminCreateUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'email_verified', Value: 'true' },
          { Name: 'given_name', Value: p.firstName.trim() },
          { Name: 'family_name', Value: p.lastName.trim() },
          { Name: 'custom:companyName', Value: p.company.trim() },
        ],
        DesiredDeliveryMediums: ['EMAIL'],   // Cognito emails the invitation (see auth/resource.ts)
      }));
      sub = attr(r.User?.Attributes, 'sub') ?? null;
      created = true;
    } catch (err) {
      if ((err as { name?: string }).name === 'UsernameExistsException') sub = await findUserSub(email);
      else throw err;
    }
  }
  if (!sub) return null;

  const now = new Date().toISOString();
  const existing = (await db.send(new GetCommand({ TableName: T.profile, Key: { id: sub } }))).Item as
    { conferences?: string } | undefined;

  const marks: Record<string, string> = (() => {
    try { return JSON.parse(existing?.conferences ?? '{}') ?? {}; } catch { return {}; }
  })();
  if (marks[eventId] !== 'attended') marks[eventId] = 'registered';

  if (!existing) {
    // Same shape the post-confirmation trigger creates (id === userId === sub).
    await db.send(new PutCommand({
      TableName: T.profile,
      Item: {
        id: sub, userId: sub, __typename: 'UserProfile',
        email,
        givenName:   p.firstName.trim(),
        familyName:  p.lastName.trim(),
        phoneNumber: '',
        companyName: p.company.trim(),
        jobTitle:    p.jobTitle.trim(),
        addressLine1: '', city: '', state: '', zipCode: '',
        country:     p.country.trim(),
        subscriptionType: 'free',
        profileCompleted: false,
        conferences: JSON.stringify(marks),
        createdAt: now, updatedAt: now,
      },
      ConditionExpression: 'attribute_not_exists(id)',
    })).catch(async err => {
      // Created meanwhile by the sign-up trigger: just add the mark.
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') throw err;
      await setMarks(sub!, marks, now);
    });
  } else {
    await setMarks(sub, marks, now);
  }
  if (created) console.log(`ACCOUNT_CREATED email=${email} event=${eventId}`);
  return sub;
}

function setMarks(sub: string, marks: Record<string, string>, now: string) {
  return db.send(new UpdateCommand({
    TableName: T.profile,
    Key: { id: sub },
    UpdateExpression: 'SET conferences = :c, updatedAt = :u',
    ExpressionAttributeValues: { ':c': JSON.stringify(marks), ':u': now },
  }));
}

// ── Submit ───────────────────────────────────────────────────────────────────

const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function normalize(raw: unknown): RegistrationInput {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const person = (v: unknown): PersonInput => {
    const p = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    return {
      firstName: clean(p.firstName), lastName: clean(p.lastName),
      email: clean(p.email).toLowerCase(), company: clean(p.company),
      jobTitle: clean(p.jobTitle), country: clean(p.country), phone: clean(p.phone),
    };
  };
  const attendees = Array.isArray(r.attendees) ? r.attendees.slice(0, 50) : [];
  return {
    eventId: clean(r.eventId),
    type: (['single', 'group', 'virtual'].includes(r.type as string) ? r.type : '') as RegistrationInput['type'],
    contact: person(r.contact),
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
    input = normalize(typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput);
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

  // Single and virtual: the contact is the attendee.
  if (input.type !== 'group' && input.attendees[0]) {
    const a = input.attendees[0];
    input.contact = {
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
  const counter = await db.send(new UpdateCommand({
    TableName: T.event,
    Key: { eventId: event.eventId },
    UpdateExpression: 'ADD regCounter :one',
    ExpressionAttributeValues: { ':one': 1 },
    ReturnValues: 'UPDATED_NEW',
  }));
  const number = registrationNumber(settings.registrationPrefix || 'REG', Number(counter.Attributes?.regCounter ?? 1));

  const now = new Date().toISOString();
  const registrationId = randomUUID();
  const c = input.contact;

  const registration = {
    id: registrationId, __typename: 'Registration',
    eventId: event.eventId, number, type: input.type, status: 'active',
    contactFirstName: c.firstName, contactLastName: c.lastName, contactEmail: c.email,
    contactCompany: c.company, contactJobTitle: c.jobTitle, contactCountry: c.country, contactPhone: c.phone,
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

  await db.send(new TransactWriteCommand({
    TransactItems: [
      { Put: { TableName: T.reg, Item: registration, ConditionExpression: 'attribute_not_exists(id)' } },
      ...attendeeItems.map(item => ({
        Put: { TableName: T.attendee, Item: item, ConditionExpression: 'attribute_not_exists(id)' },
      })),
    ],
  }));
  console.log(`REGISTERED number=${number} event=${event.eventId} attendees=${attendeeItems.length} total=${totalCents}${preview ? ' (test)' : ''}`);

  // Accounts: best effort, after the registration is safely saved.
  const people = new Map<string, PersonInput>();
  people.set(c.email, c);
  for (const a of attendees) people.set(a.email, a);
  for (const [email, person] of people) {
    try {
      const sub = await ensureAccount(person, event.eventId);
      if (!sub) continue;
      if (email === c.email) {
        await db.send(new UpdateCommand({
          TableName: T.reg, Key: { id: registrationId },
          UpdateExpression: 'SET contactUserId = :u', ExpressionAttributeValues: { ':u': sub },
        }));
      }
      for (const item of attendeeItems.filter(i => i.email === email)) {
        await db.send(new UpdateCommand({
          TableName: T.attendee, Key: { id: item.id },
          UpdateExpression: 'SET userId = :u', ExpressionAttributeValues: { ':u': sub },
        }));
      }
    } catch (err) {
      console.error(`ACCOUNT_LINK_FAILED number=${number} email=${email}`, err);
    }
  }

  return {
    ok: true, number, totalCents, dueDate: due, paymentMethod: input.paymentMethod,
    attendeeCount: attendeeItems.length, preview,
    checkPayableTo: settings.checkPayableTo,
    checkMailingAddress: settings.checkMailingAddress,
    wireInstructions: settings.wireInstructions,
  };
}

// ── Entry ────────────────────────────────────────────────────────────────────

export const handler: AppSyncResolverHandler<Record<string, unknown>, unknown> = async (event) => {
  const identity = event.identity as Identity;
  try {
    switch (event.info.fieldName) {
      case 'conferenceRegistrationInfo':
        return await info(event.arguments.eventId as string | undefined, identity);
      case 'submitConferenceRegistration':
        return await submit(event.arguments.input, identity);
      default:
        throw new Error(`Unknown field ${event.info.fieldName}`);
    }
  } catch (err) {
    console.error('REGISTRATION_ERROR', err);
    if (event.info.fieldName === 'submitConferenceRegistration') {
      return fail('Something went wrong saving your registration. Please try again, or contact us.');
    }
    return { available: false, message: 'Registration is temporarily unavailable. Please try again shortly.' };
  }
};
