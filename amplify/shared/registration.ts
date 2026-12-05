/**
 * registration.ts
 * What the registration form sends and the checks applied to it. The form
 * runs these checks for quick feedback; the conferenceRegister function
 * runs them again on the server, which is the one that counts.
 */

import type { RegistrationType } from './conferenceEvent';

export type Attendance = 'in_person' | 'virtual';
export type PaymentMethod = 'check' | 'wire' | 'card';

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
  contact:       PersonInput;   // single/virtual: the same person as the attendee
  attendees:     AttendeeInput[];
  paymentMethod: PaymentMethod;
  agreed:        boolean;
};

/** What the server returns to the form. */
export type RegistrationResult =
  | {
      ok: true;
      number:        string;
      totalCents:    number;
      dueDate:       string;
      paymentMethod: PaymentMethod;
      attendeeCount: number;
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

export const emptyAttendee = (attendance: Attendance, meals: string[]): AttendeeInput => ({
  ...emptyPerson(), attendance, badgeName: '', meals, dietary: '', accessibility: '',
});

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
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === 'string' && v.length > MAX_LEN) out.push(`${who}: ${k} is too long.`);
  }
  return out;
}

/** Every problem with a registration (empty = fine). maxGroupSize from the event. */
export function registrationProblems(r: RegistrationInput, maxGroupSize: number): string[] {
  const out: string[] = [];
  const n = r.attendees.length;

  if (r.type === 'single' || r.type === 'virtual') {
    if (n !== 1) out.push('Please enter exactly one attendee.');
  } else if (r.type === 'group') {
    if (n < 2) out.push('A group needs at least 2 attendees.');
    if (n > maxGroupSize) out.push(`A group can have at most ${maxGroupSize} attendees.`);
  } else {
    out.push('Please choose a registration type.');
  }

  if (r.type === 'group') out.push(...personProblems(r.contact, 'Contact person', false));

  r.attendees.forEach((a, i) => {
    out.push(...personProblems(a, n > 1 ? `Attendee ${i + 1}` : 'Attendee', true));
    if (r.type === 'single' && a.attendance !== 'in_person') out.push('A single registration is for in-person attendance.');
    if (r.type === 'virtual' && a.attendance !== 'virtual') out.push('A virtual registration is for virtual attendance.');
    for (const k of ['badgeName', 'dietary', 'accessibility'] as const) {
      if ((a[k] ?? '').length > 500) out.push(`Attendee ${i + 1}: ${k} is too long.`);
    }
  });

  const emails = r.attendees.map(a => a.email.trim().toLowerCase()).filter(Boolean);
  if (new Set(emails).size !== emails.length) out.push('Each attendee needs their own email address.');

  if (!ENABLED_PAYMENT_METHODS.includes(r.paymentMethod)) out.push('Please choose a payment method.');
  if (!r.agreed) out.push('Please accept the registration terms.');
  return out;
}

/** "conf27" + 42 → "OPC27-0042" */
export const registrationNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(4, '0')}`;
