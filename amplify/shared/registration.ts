/**
 * registration.ts
 * What the registration form sends and the checks applied to it. The form
 * runs these checks for quick feedback; the conferenceRegister function
 * runs them again on the server, which is the one that counts.
 */

import type { RegistrationType, SponsorLevel } from './conferenceEvent';

export type Attendance = 'in_person' | 'virtual';
export type PaymentMethod = 'check' | 'wire' | 'card';

/**
 * Individual = 1 person in person; Virtual = 1 person online (no group rate);
 * Group = 3 up to the event's maxGroupSize, all in person. Two people each
 * register on their own.
 */
export const SINGLE_MAX = 1;
export const GROUP_MIN = 3;

/** Payment methods offered now. Card is added once Clover is connected. */
export const ENABLED_PAYMENT_METHODS: PaymentMethod[] = ['check', 'wire'];

export type PersonInput = {
  firstName: string;
  lastName:  string;
  email:     string;
  company:   string;
  jobTitle:  string;
  country:   string;
  phone:     string;
};

/** The contact's company address, asked once per registration (for the invoice). */
export type AddressInput = {
  address: string;
  city:    string;
  state:   string;
  zip:     string;
};
export type ContactInput = PersonInput & AddressInput;

export type AttendeeInput = PersonInput & {
  attendance:    Attendance;
  badgeName:     string;
  meals:         string[];    // Meal ids
  dietary:       string;
  accessibility: string;
};

export type RegistrationInput = {
  eventId:       string;
  type:          RegistrationType;
  contact:       ContactInput;  // single/virtual: the same person as the attendee
  attendees:     AttendeeInput[];
  paymentMethod: PaymentMethod;
  agreed:        boolean;
};

/** The sponsorship form, sent through the same mutation (type "sponsor"). */
export type SponsorInput = {
  eventId:       string;
  type:          'sponsor';
  levelId:       string;        // SponsorLevel id
  contact:       ContactInput;
  paymentMethod: PaymentMethod;
};

/** What the server returns to the form. */
export type RegistrationResult =
  | {
      ok: true;
      number:        string;
      totalCents:    number;
      dueDate:       string;
      paymentMethod: PaymentMethod;
      attendeeCount: number;    // 0 for a sponsorship
      sponsorLevel?: string;    // the sponsorship's name
      preview:       boolean;   // made while the event was still a draft (admin test)
      checkPayableTo:      string;
      checkMailingAddress: string;
      wireInstructions:    string;
    }
  | { ok: false; error: string };

/** Public details the form needs (from the conferenceRegistrationInfo query). */
export type RegistrationInfo =
  | {
      available: true;
      preview:   boolean;   // draft event shown to an admin
      eventId:   string;
      name:      string;
      startDate: string;
      endDate:   string;
      venue:     string;
      city:      string;
      meals:     { id: string; day: string; label: string }[];
      maxGroupSize: number;
      price: { singleCents: number; groupCents: number; virtualCents: number; until: string } | null;
      paymentMethods: PaymentMethod[];
      paymentDueText: string;
      sponsorLevels:  SponsorLevel[];
      sponsorDueText: string;
    }
  | { available: false; message: string };

// ── Checks ───────────────────────────────────────────────────────────────────

// No quotes or backslashes: the address is used in a Cognito filter.
const EMAIL_RE = /^[^\s@"\\]+@[^\s@"\\]+\.[^\s@"\\]{2,}$/;
export const isEmail = (v: string) => EMAIL_RE.test(v.trim());

const MAX_LEN = 200;

export const emptyPerson = (): PersonInput => ({
  firstName: '', lastName: '', email: '', company: '', jobTitle: '', country: '', phone: '',
});

export const emptyAddress = (): AddressInput => ({ address: '', city: '', state: '', zip: '' });

export const emptyAttendee = (attendance: Attendance, meals: string[]): AttendeeInput => ({
  ...emptyPerson(), attendance, badgeName: '', meals, dietary: '', accessibility: '',
});

/** Countries whose addresses need a state/province and postal code. */
export const needsStateZip = (country: string) =>
  /^(the )?(us|usa|united states|united states of america|america|canada)$/
    .test(country.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim());

/** Problems with the contact's company address (country included). */
export function addressProblems(c: ContactInput, who: string): string[] {
  const out: string[] = [];
  const need = (v: string, label: string) => { if (!v.trim()) out.push(`${who}: ${label} is required.`); };
  need(c.address, 'company address');
  need(c.city, 'city');
  if (needsStateZip(c.country)) {
    need(c.state, 'state / province');
    need(c.zip, 'zip / postal code');
  }
  for (const k of ['address', 'city', 'state', 'zip'] as const) {
    if (c[k].length > MAX_LEN) out.push(`${who}: ${k} is too long.`);
  }
  return out;
}

/** Problems with one person's details, e.g. ["First name is required."]. */
export function personProblems(p: PersonInput, who: string, requireAll: boolean): string[] {
  const out: string[] = [];
  const need = (v: string, label: string) => { if (!v.trim()) out.push(`${who}: ${label} is required.`); };
  need(p.firstName, 'first name');
  need(p.lastName, 'last name');
  need(p.email, 'email');
  need(p.company, 'company');
  if (requireAll) {
    need(p.jobTitle, 'job title');
    need(p.country, 'country');
  }
  if (p.email.trim() && !isEmail(p.email)) out.push(`${who}: the email address doesn't look right.`);
  for (const k of Object.keys(emptyPerson()) as (keyof PersonInput)[]) {
    if (p[k].length > MAX_LEN) out.push(`${who}: ${k} is too long.`);
  }
  return out;
}

/** Every problem with a registration (empty = fine). maxGroupSize from the event. */
export function registrationProblems(r: RegistrationInput, maxGroupSize: number): string[] {
  const out: string[] = [];
  const n = r.attendees.length;

  if (r.type === 'single') {
    if (n !== 1) out.push(`An individual registration is for one person. Two people each register separately; for ${GROUP_MIN} or more, choose Group.`);
  } else if (r.type === 'virtual') {
    if (n !== 1) out.push('Please enter exactly one attendee.');
  } else if (r.type === 'group') {
    if (n < GROUP_MIN) out.push(`A group needs at least ${GROUP_MIN} attendees. For 1 or 2 people, each person registers separately as Individual.`);
    if (n > maxGroupSize) out.push(`A group can have at most ${maxGroupSize} attendees.`);
  } else {
    out.push('Please choose a registration type.');
  }

  if (r.type === 'group') {
    out.push(...personProblems(r.contact, 'Contact person', false));
    if (!r.contact.country.trim()) out.push('Contact person: country is required.');
  }
  out.push(...addressProblems(r.contact, r.type === 'group' ? 'Contact person' : 'Attendee'));

  r.attendees.forEach((a, i) => {
    out.push(...personProblems(a, n > 1 ? `Attendee ${i + 1}` : 'Attendee', true));
    if (r.type === 'single' && a.attendance !== 'in_person') out.push('An individual registration is for in-person attendance.');
    if (r.type === 'virtual' && a.attendance !== 'virtual') out.push('A virtual registration is for virtual attendance.');
    for (const k of ['badgeName', 'dietary', 'accessibility'] as const) {
      if ((a[k] ?? '').length > 500) out.push(`Attendee ${i + 1}: ${k} is too long.`);
    }
  });

  if (r.type === 'group' && r.attendees.some(a => a.attendance !== 'in_person')) {
    out.push('Group attendees attend in person. Register virtual attendees separately.');
  }

  const emails = r.attendees.map(a => a.email.trim().toLowerCase()).filter(Boolean);
  if (new Set(emails).size !== emails.length) out.push('Each attendee needs their own email address.');

  if (!ENABLED_PAYMENT_METHODS.includes(r.paymentMethod)) out.push('Please choose a payment method.');
  if (!r.agreed) out.push('Please accept the registration terms.');
  return out;
}

/** Every problem with a sponsorship sign-up (empty = fine). */
export function sponsorProblems(s: SponsorInput, levels: SponsorLevel[]): string[] {
  const out: string[] = [];
  if (!levels.some(l => l.id === s.levelId)) out.push('Please choose a sponsorship type.');
  out.push(...personProblems(s.contact, 'Contact', true), ...addressProblems(s.contact, 'Contact'));
  if (!ENABLED_PAYMENT_METHODS.includes(s.paymentMethod)) out.push('Please choose a payment method.');
  return out;
}

/** "OPC27" + 1 → "OPC27-S001" (counted apart from registrations) */
export const sponsorNumber = (prefix: string, n: number) => `${prefix}-S${String(n).padStart(3, '0')}`;

/** "conf27" + 42 → "OPC27-0042" */
export const registrationNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(4, '0')}`;

// ── Payments (stage 3) ───────────────────────────────────────────────────────

/** One money movement on a registration, stored in Registration.payments (JSON). */
export type Payment = {
  id:        string;
  kind:      'payment' | 'refund';
  date:      string;   // YYYY-MM-DD the money moved
  cents:     number;   // always positive
  method:    string;   // check | wire | card | other
  reference: string;   // check number, wire reference…
  at:        string;   // ISO time recorded
  by:        string;   // admin who recorded it
};

export type PaymentStatus = 'pending' | 'partial' | 'paid' | 'overpaid' | 'refunded' | 'none';

export function paymentSummary(totalCents: number, payments: Payment[]) {
  const paidCents     = payments.filter(p => p.kind === 'payment').reduce((s, p) => s + p.cents, 0);
  const refundedCents = payments.filter(p => p.kind === 'refund').reduce((s, p) => s + p.cents, 0);
  const netPaidCents  = paidCents - refundedCents;
  const balanceCents  = totalCents - netPaidCents;
  let status: PaymentStatus;
  if (totalCents <= 0) status = netPaidCents > 0 ? 'overpaid' : refundedCents > 0 ? 'refunded' : 'none';
  else if (balanceCents < 0) status = 'overpaid';
  else if (balanceCents === 0) status = 'paid';
  else status = netPaidCents > 0 ? 'partial' : 'pending';
  return { paidCents, refundedCents, netPaidCents, balanceCents, status };
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Unpaid', partial: 'Part paid', paid: 'Paid', overpaid: 'Refund due',
  refunded: 'Refunded', none: 'Nothing owed',
};
