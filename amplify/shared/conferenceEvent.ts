/**
 * conferenceEvent.ts
 * Shapes and rules for a conference event (the Event model): monthly
 * prices, meals and payment/invoice settings. Shared by the admin screens
 * and, later, the registration Lambda — so the price a registrant pays is
 * always worked out on the server with these same rules.
 *
 * Money is stored in whole cents (USD) to avoid rounding errors.
 */

export type RegistrationType = 'single' | 'group' | 'virtual';

/** One price period, e.g. all of January. Dates are inclusive, YYYY-MM-DD. */
export type PricePeriod = {
  from:           string;
  to:             string;
  singleCents:    number;   // one in-person attendee
  groupCents:     number;   // per in-person attendee in a group
  virtualCents:   number;   // per virtual attendee
};

export type Meal = {
  id:    string;   // stable key stored on each attendee, e.g. "2027-04-05-breakfast"
  day:   string;   // YYYY-MM-DD
  label: string;   // "Breakfast"
};

/** A sponsorship offered on the sponsorship form, e.g. Gold, $6,500. */
export type SponsorLevel = {
  id:    string;   // stable key, e.g. "gold"
  name:  string;   // "Gold Sponsorship"
  cents: number;
};

export type EventSettings = {
  registrationPrefix: string;   // "OPC27" → OPC27-0001
  maxGroupSize:       number;   // 10
  paymentDueDays:     number;   // days after registering
  paymentDueBy:       string;   // latest due date, YYYY-MM-DD ('' = none)
  checkPayableTo:     string;
  checkMailingAddress: string;
  wireInstructions:   string;
  invoiceCompany:     string;
  invoiceAddress:     string;
  invoiceEmail:       string;
  invoicePhone:       string;
  invoiceTaxId:       string;
  proceedingsAccessMonths: number;   // 3
  sponsorLevels:      SponsorLevel[];   // empty = no sponsorship form
};

export const EVENT_STATUSES = ['draft', 'open', 'closed'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

// ── Defaults (conf27) ────────────────────────────────────────────────────────

export const defaultMeals = (day1: string, day2: string): Meal[] => [
  { id: `${day1}-breakfast`, day: day1, label: 'Breakfast' },
  { id: `${day1}-lunch`,     day: day1, label: 'Lunch' },
  { id: `${day1}-dinner`,    day: day1, label: 'Dinner' },
  { id: `${day2}-breakfast`, day: day2, label: 'Breakfast' },
  { id: `${day2}-lunch`,     day: day2, label: 'Lunch' },
];

export const defaultSponsorLevels = (): SponsorLevel[] => [
  { id: 'gold',      name: 'Gold Sponsorship',      cents: 650000 },
  { id: 'silver',    name: 'Silver Sponsorship',    cents: 450000 },
  { id: 'bronze',    name: 'Bronze Sponsorship',    cents: 300000 },
  { id: 'exhibitor', name: 'Exhibitor Sponsorship', cents: 150000 },
];

export const defaultSettings = (prefix: string): EventSettings => ({
  registrationPrefix: prefix,
  maxGroupSize:       10,
  paymentDueDays:     30,
  paymentDueBy:       '',
  checkPayableTo:     '',
  checkMailingAddress: '',
  wireInstructions:   '',
  invoiceCompany:     '',
  invoiceAddress:     '',
  invoiceEmail:       'registration@opportunitycrudes.com',
  invoicePhone:       '',
  invoiceTaxId:       '',
  proceedingsAccessMonths: 3,
  sponsorLevels:      defaultSponsorLevels(),
});

// ── Parsing (stored as JSON strings) ─────────────────────────────────────────

function parseJson(raw: unknown): unknown {
  let v = raw;
  for (let i = 0; i < 3 && typeof v === 'string'; i++) {
    try { v = JSON.parse(v); } catch { return null; }
  }
  return v;
}

const cents = (v: unknown) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function parsePrices(raw: unknown): PricePeriod[] {
  const v = parseJson(raw);
  if (!Array.isArray(v)) return [];
  return v
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
    .map(p => ({
      from: str(p.from), to: str(p.to),
      singleCents: cents(p.singleCents), groupCents: cents(p.groupCents), virtualCents: cents(p.virtualCents),
    }))
    .sort((a, b) => a.from.localeCompare(b.from));
}

export function parseMeals(raw: unknown): Meal[] {
  const v = parseJson(raw);
  if (!Array.isArray(v)) return [];
  return v
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
    .map(m => ({ id: str(m.id), day: str(m.day), label: str(m.label) }))
    .filter(m => m.id && m.label);
}

/** Events saved before sponsorships existed get the default levels. */
function parseSponsorLevels(v: unknown): SponsorLevel[] {
  if (!Array.isArray(v)) return defaultSponsorLevels();
  return v
    .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
    .map(l => ({ id: str(l.id), name: str(l.name), cents: cents(l.cents) }))
    .filter(l => l.id && l.name);
}

export function parseSettings(raw: unknown, prefix = ''): EventSettings {
  const v = parseJson(raw);
  const d = defaultSettings(prefix);
  if (!v || typeof v !== 'object') return d;
  const s = v as Record<string, unknown>;
  const num = (x: unknown, fallback: number) => {
    const n = Number(x);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
  };
  return {
    registrationPrefix: str(s.registrationPrefix) || d.registrationPrefix,
    maxGroupSize:       num(s.maxGroupSize, d.maxGroupSize),
    paymentDueDays:     num(s.paymentDueDays, d.paymentDueDays),
    paymentDueBy:       str(s.paymentDueBy),
    checkPayableTo:     str(s.checkPayableTo),
    checkMailingAddress: str(s.checkMailingAddress),
    wireInstructions:   str(s.wireInstructions),
    invoiceCompany:     str(s.invoiceCompany),
    invoiceAddress:     str(s.invoiceAddress),
    invoiceEmail:       str(s.invoiceEmail) || d.invoiceEmail,
    invoicePhone:       str(s.invoicePhone),
    invoiceTaxId:       str(s.invoiceTaxId),
    proceedingsAccessMonths: num(s.proceedingsAccessMonths, d.proceedingsAccessMonths),
    sponsorLevels:      parseSponsorLevels(s.sponsorLevels),
  };
}

// ── Rules ────────────────────────────────────────────────────────────────────

/** Problems with a price table (empty list = fine). */
export function priceProblems(periods: PricePeriod[]): string[] {
  const problems: string[] = [];
  periods.forEach((p, i) => {
    const n = `Row ${i + 1}`;
    if (!isDate(p.from) || !isDate(p.to)) problems.push(`${n}: both dates are required.`);
    else if (p.from > p.to) problems.push(`${n}: "From" is after "To".`);
  });
  const sorted = [...periods].filter(p => isDate(p.from) && isDate(p.to)).sort((a, b) => a.from.localeCompare(b.from));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].from <= sorted[i - 1].to) {
      problems.push(`${sorted[i - 1].from}–${sorted[i - 1].to} overlaps ${sorted[i].from}–${sorted[i].to}.`);
    }
  }
  return problems;
}

/** The price period covering a date (YYYY-MM-DD), or null if none. */
export function periodFor(periods: PricePeriod[], date: string): PricePeriod | null {
  return periods.find(p => p.from <= date && date <= p.to) ?? null;
}

/**
 * Price per attendee for a registration made on `date`.
 * Group members attending virtually pay the virtual price.
 */
export function attendeePriceCents(
  period: PricePeriod, type: RegistrationType, virtual: boolean,
): number {
  if (virtual || type === 'virtual') return period.virtualCents;
  return type === 'group' ? period.groupCents : period.singleCents;
}

/** Payment due date: N days after registering, but no later than paymentDueBy. */
export function dueDate(settings: EventSettings, registeredOn: string): string {
  const d = new Date(`${registeredOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + settings.paymentDueDays);
  const byDays = d.toISOString().slice(0, 10);
  return settings.paymentDueBy && settings.paymentDueBy < byDays ? settings.paymentDueBy : byDays;
}

export const formatCents = (c: number) =>
  `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "1,250.50" / "1250.5" / "$1250" → 125050 cents; null if not a valid amount. */
export function dollarsToCents(input: string): number | null {
  const t = input.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(parseFloat(t) * 100);
}
