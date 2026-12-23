'use client';
// app/admin/events/page.tsx
// Conference events (conf27, conf28, …): dates, status, monthly prices,
// meals, payment/invoice settings. Registration (stage 2) reads from here.

import { useEffect, useMemo, useState, useTransition } from 'react';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '@/amplify/data/resource';
import { useMessage } from '@/lib/utils';
import {
  type PricePeriod, type Meal, type EventSettings, type SponsorLevel, type EventStatus,
  EVENT_STATUSES, defaultMeals, defaultSettings,
  parsePrices, parseMeals, parseSettings,
  priceProblems, periodFor, formatCents, dollarsToCents,
} from '@/amplify/shared/conferenceEvent';

const client = generateClient<Schema>({ authMode: 'userPool' });

type EventRecord = Schema['ConferenceEvent']['type'];

type PriceRow = { from: string; to: string; single: string; group: string; virtual: string };

type SponsorRow = { id: string; name: string; price: string };

type Form = {
  eventId:   string;
  name:      string;
  startDate: string;
  endDate:   string;
  venue:     string;
  city:      string;
  status:    EventStatus;
  capacity:  string;
  prices:    PriceRow[];
  meals:     Meal[];
  sponsors:  SponsorRow[];   // settings.sponsorLevels while editing
  settings:  EventSettings;
};

const today = () => new Date().toISOString().slice(0, 10);
const dollars = (c: number) => (c / 100).toFixed(2);
const sponsorRows = (s: EventSettings): SponsorRow[] =>
  s.sponsorLevels.map(l => ({ id: l.id, name: l.name, price: dollars(l.cents) }));

/** "conf27" → "OPC27" */
const prefixFor = (eventId: string) => `OPC${eventId.replace(/\D/g, '') || ''}`;

function conf27Defaults(): Form {
  return {
    eventId: 'conf27',
    name: '10th Opportunity Crudes Conference',
    startDate: '2027-04-05',
    endDate: '2027-04-06',
    venue: '',
    city: 'Houston, TX (US)',
    status: 'draft',
    capacity: '',
    prices: [],
    meals: defaultMeals('2027-04-05', '2027-04-06'),
    sponsors: sponsorRows(defaultSettings('OPC27')),
    settings: { ...defaultSettings('OPC27'), paymentDueBy: '2027-04-01' },
  };
}

function blankForm(): Form {
  return {
    eventId: '', name: '', startDate: '', endDate: '', venue: '', city: '',
    status: 'draft', capacity: '', prices: [], meals: [],
    sponsors: sponsorRows(defaultSettings('')), settings: defaultSettings(''),
  };
}

function toForm(e: EventRecord): Form {
  return {
    eventId:   e.eventId,
    name:      e.name,
    startDate: e.startDate,
    endDate:   e.endDate,
    venue:     e.venue ?? '',
    city:      e.city ?? '',
    status:    (e.status as EventStatus) ?? 'draft',
    capacity:  e.capacity != null ? String(e.capacity) : '',
    prices:    parsePrices(e.prices).map(p => ({
      from: p.from, to: p.to,
      single: dollars(p.singleCents), group: dollars(p.groupCents), virtual: dollars(p.virtualCents),
    })),
    meals:     parseMeals(e.meals),
    sponsors:  sponsorRows(parseSettings(e.settings, prefixFor(e.eventId))),
    settings:  parseSettings(e.settings, prefixFor(e.eventId)),
  };
}

/** Last day of the month of a YYYY-MM-DD date. */
function monthEnd(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// ─── Small components ─────────────────────────────────────────────────────────

function Section({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
      <div>
        <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">{title}</h2>
        {hint && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
      {children}
      {hint && <p className="text-xs text-slate-400 mt-1">{hint}</p>}
    </div>
  );
}

const inputCls = 'w-full border rounded px-3 py-2 text-sm disabled:bg-slate-50';

function StatusBadge({ status }: { status: string | null | undefined }) {
  const cls = status === 'open' ? 'bg-green-100 text-green-700'
    : status === 'closed' ? 'bg-slate-200 text-slate-600'
    : 'bg-yellow-100 text-yellow-700';
  return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${cls}`}>{status ?? 'draft'}</span>;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AdminEventsPage() {
  const [events, setEvents]   = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView]       = useState<'list' | 'create' | 'edit'>('list');
  const [form, setForm]       = useState<Form>(blankForm());
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { message, showMessage } = useMessage();

  async function load() {
    setLoading(true);
    try {
      const all: EventRecord[] = [];
      let nextToken: string | null | undefined;
      do {
        const r = await client.models.ConferenceEvent.list({ limit: 100, nextToken });
        if (r.errors?.length) throw new Error(r.errors[0].message);
        all.push(...r.data);
        nextToken = r.nextToken;
      } while (nextToken);
      all.sort((a, b) => b.startDate.localeCompare(a.startDate));
      setEvents(all);
    } catch (e) {
      showMessage('❌ ' + (e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  // ── Validation & save ──
  function buildRecord(): { record?: Parameters<typeof client.models.ConferenceEvent.create>[0]; error?: string } {
    if (!/^[a-z][a-z0-9]{1,30}$/.test(form.eventId)) return { error: 'Event ID: lowercase letters and digits, e.g. conf27.' };
    if (!form.name.trim()) return { error: 'Name is required.' };
    if (!form.startDate || !form.endDate) return { error: 'Start and end dates are required.' };
    if (form.startDate > form.endDate) return { error: 'Start date is after end date.' };

    const prices: PricePeriod[] = [];
    for (const [i, r] of form.prices.entries()) {
      const s = dollarsToCents(r.single), g = dollarsToCents(r.group), v = dollarsToCents(r.virtual);
      if (s == null || g == null || v == null) return { error: `Price row ${i + 1}: enter amounts like 1250 or 1250.00.` };
      prices.push({ from: r.from, to: r.to, singleCents: s, groupCents: g, virtualCents: v });
    }
    const problems = priceProblems(prices);
    if (problems.length) return { error: 'Prices: ' + problems.join(' ') };

    const meals = form.meals.filter(m => m.label.trim() && m.day);
    if (new Set(meals.map(m => m.id)).size !== meals.length) return { error: 'Two meals have the same day and name.' };

    const sponsorLevels: SponsorLevel[] = [];
    for (const [i, r] of form.sponsors.entries()) {
      const c = dollarsToCents(r.price);
      if (!r.name.trim() || !c) return { error: `Sponsorship row ${i + 1}: enter a name and an amount above zero.` };
      sponsorLevels.push({ id: r.id, name: r.name.trim(), cents: c });
    }

    const capacity = form.capacity.trim() ? parseInt(form.capacity, 10) : null;
    if (form.capacity.trim() && (!Number.isFinite(capacity) || (capacity as number) < 1)) {
      return { error: 'Capacity must be a whole number (or empty for no limit).' };
    }
    if (!/^[A-Z0-9]{2,12}$/.test(form.settings.registrationPrefix)) {
      return { error: 'Registration number prefix: capital letters and digits, e.g. OPC27.' };
    }

    return {
      record: {
        eventId:   form.eventId,
        name:      form.name.trim(),
        startDate: form.startDate,
        endDate:   form.endDate,
        venue:     form.venue.trim() || null,
        city:      form.city.trim() || null,
        status:    form.status,
        capacity,
        prices:    JSON.stringify(prices),
        meals:     JSON.stringify(meals),
        settings:  JSON.stringify({ ...form.settings, sponsorLevels }),
      },
    };
  }

  function save() {
    const { record, error } = buildRecord();
    if (error || !record) { showMessage('❌ ' + error); return; }
    startTransition(async () => {
      try {
        if (view === 'create') {
          const { data: existing } = await client.models.ConferenceEvent.get({ eventId: record.eventId });
          if (existing) { showMessage(`❌ An event "${record.eventId}" already exists.`); return; }
          const r = await client.models.ConferenceEvent.create(record);
          if (r.errors?.length) throw new Error(r.errors[0].message);
        } else {
          const r = await client.models.ConferenceEvent.update(record);
          if (r.errors?.length) throw new Error(r.errors[0].message);
        }
        showMessage('✅ Event saved.');
        setView('list');
        load();
      } catch (e) {
        showMessage('❌ ' + (e as Error).message);
      }
    });
  }

  function remove(eventId: string) {
    startTransition(async () => {
      try {
        const r = await client.models.ConferenceEvent.delete({ eventId });
        if (r.errors?.length) throw new Error(r.errors[0].message);
        showMessage('✅ Event deleted.');
        setDeleteId(null);
        load();
      } catch (e) {
        showMessage('❌ ' + (e as Error).message);
      }
    });
  }

  // ── List ──
  if (view === 'list') {
    const hasConf27 = events.some(e => e.eventId === 'conf27');
    return (
      <div className="p-6 space-y-5 max-w-5xl">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-800">Conference Events</h1>
            <p className="text-sm text-slate-500 mt-1">
              One row per conference. Registration uses its dates, prices, meals and payment details.
            </p>
          </div>
          <div className="flex gap-2">
            {!hasConf27 && !loading && (
              <button
                onClick={() => { setForm(conf27Defaults()); setView('create'); }}
                className="px-4 py-2 bg-white border border-amber-600 text-amber-700 rounded-lg text-sm font-semibold hover:bg-amber-50"
              >
                + Start conf27
              </button>
            )}
            <button
              onClick={() => { setForm(blankForm()); setView('create'); }}
              className="px-4 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700"
            >
              + New event
            </button>
          </div>
        </div>

        {message && <div className="px-4 py-2 rounded-lg bg-slate-100 text-sm">{message}</div>}

        <div className="border rounded-xl overflow-hidden shadow-sm bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b">
              <tr>
                {['Event', 'Name', 'Dates', 'Status', 'Price today (single / group / virtual)', ''].map(h => (
                  <th key={h} className="text-left px-4 py-3 font-medium text-slate-600">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {events.map(e => {
                const p = periodFor(parsePrices(e.prices), today());
                return (
                  <tr key={e.eventId} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs">{e.eventId}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{e.name}</td>
                    <td className="px-4 py-3 text-slate-600">{e.startDate} – {e.endDate}</td>
                    <td className="px-4 py-3"><StatusBadge status={e.status} /></td>
                    <td className="px-4 py-3 text-slate-600">
                      {p ? `${formatCents(p.singleCents)} / ${formatCents(p.groupCents)} / ${formatCents(p.virtualCents)}`
                         : <span className="text-amber-700">No price for today</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <button onClick={() => { setForm(toForm(e)); setView('edit'); }}
                          className="px-3 py-1 bg-blue-50 text-blue-700 rounded text-xs font-medium hover:bg-blue-100">Edit</button>
                        <button onClick={() => setDeleteId(e.eventId)}
                          className="px-3 py-1 bg-red-50 text-red-700 rounded text-xs font-medium hover:bg-red-100">Delete</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && events.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">No events yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {deleteId && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl p-6 shadow-xl space-y-4 w-96">
              <p className="font-semibold text-slate-800">Delete event {deleteId}?</p>
              <p className="text-sm text-slate-500">
                This removes its prices, meals and settings. Only do this for an event with no registrations.
              </p>
              <div className="flex gap-3">
                <button onClick={() => remove(deleteId)} disabled={isPending}
                  className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-50">
                  {isPending ? 'Deleting…' : 'Delete'}
                </button>
                <button onClick={() => setDeleteId(null)}
                  className="px-4 py-2 bg-gray-200 rounded-lg text-sm font-semibold hover:bg-gray-300">Cancel</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Create / edit ──
  return (
    <EventForm
      form={form}
      setForm={setForm}
      isEdit={view === 'edit'}
      saving={isPending}
      message={message}
      onSave={save}
      onCancel={() => setView('list')}
    />
  );
}

// ─── Form ─────────────────────────────────────────────────────────────────────

function EventForm({ form, setForm, isEdit, saving, message, onSave, onCancel }: {
  form: Form;
  setForm: (f: Form) => void;
  isEdit: boolean;
  saving: boolean;
  message: string;
  onSave: () => void;
  onCancel: () => void;
}) {
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const setS = (patch: Partial<EventSettings>) => setForm({ ...form, settings: { ...form.settings, ...patch } });

  // Prices
  const setPrice = (i: number, patch: Partial<PriceRow>) =>
    set({ prices: form.prices.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  function addMonth() {
    const last = form.prices[form.prices.length - 1];
    const from = last?.to ? nextDay(last.to) : today().slice(0, 8) + '01';
    set({
      prices: [...form.prices, {
        from, to: monthEnd(from),
        single: last?.single ?? '', group: last?.group ?? '', virtual: last?.virtual ?? '',
      }],
    });
  }

  const pricePreview = useMemo(() => {
    const parsed: PricePeriod[] = [];
    for (const r of form.prices) {
      const s = dollarsToCents(r.single), g = dollarsToCents(r.group), v = dollarsToCents(r.virtual);
      if (s == null || g == null || v == null) return null;
      parsed.push({ from: r.from, to: r.to, singleCents: s, groupCents: g, virtualCents: v });
    }
    return { problems: priceProblems(parsed), current: periodFor(parsed, today()) };
  }, [form.prices]);

  // Meals
  const setMeal = (i: number, patch: Partial<Meal>) =>
    set({ meals: form.meals.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  function addMeal() {
    const day = form.meals[form.meals.length - 1]?.day ?? form.startDate;
    // A new stable id; it never changes, so renaming a meal keeps attendees' choices.
    const id = `${day || 'day'}-meal-${Math.random().toString(36).slice(2, 7)}`;
    set({ meals: [...form.meals, { id, day, label: '' }] });
  }
  const setSponsor = (i: number, patch: Partial<SponsorRow>) =>
    set({ sponsors: form.sponsors.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  function moveMeal(i: number, d: -1 | 1) {
    const meals = [...form.meals];
    const j = i + d;
    if (j < 0 || j >= meals.length) return;
    [meals[i], meals[j]] = [meals[j], meals[i]];
    set({ meals });
  }

  return (
    <div className="p-6 space-y-5 max-w-4xl">
      <div className="flex items-center gap-3">
        <button onClick={onCancel} className="text-sm text-slate-500 hover:text-slate-800">← Back</button>
        <h1 className="text-xl font-bold text-slate-800">{isEdit ? `Edit ${form.eventId}` : 'New event'}</h1>
      </div>

      {message && <div className="px-4 py-2 rounded-lg bg-slate-100 text-sm">{message}</div>}

      <Section title="Event">
        <div className="grid grid-cols-3 gap-4">
          <Field label="Event ID *" hint={isEdit ? 'Cannot be changed.' : 'e.g. conf27'}>
            <input className={`${inputCls} font-mono`} disabled={isEdit} value={form.eventId}
              onChange={e => {
                const eventId = e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '');
                const autoPrefix = form.settings.registrationPrefix === prefixFor(form.eventId);
                setForm({
                  ...form, eventId,
                  settings: autoPrefix ? { ...form.settings, registrationPrefix: prefixFor(eventId) } : form.settings,
                });
              }} />
          </Field>
          <div className="col-span-2">
            <Field label="Name *">
              <input className={inputCls} value={form.name} onChange={e => set({ name: e.target.value })} />
            </Field>
          </div>
          <Field label="Start date *">
            <input type="date" className={inputCls} value={form.startDate} onChange={e => set({ startDate: e.target.value })} />
          </Field>
          <Field label="End date *">
            <input type="date" className={inputCls} value={form.endDate} onChange={e => set({ endDate: e.target.value })} />
          </Field>
          <Field label="City">
            <input className={inputCls} value={form.city} onChange={e => set({ city: e.target.value })} />
          </Field>
          <div className="col-span-3">
            <Field label="Venue">
              <input className={inputCls} placeholder="Hotel / venue name and address" value={form.venue}
                onChange={e => set({ venue: e.target.value })} />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="Registration"
        hint="Draft: only admins can see the registration form (for testing). Open: anyone can register. Closed: no new registrations.">
        <div className="grid grid-cols-4 gap-4">
          <Field label="Status">
            <select className={inputCls} value={form.status} onChange={e => set({ status: e.target.value as EventStatus })}>
              {EVENT_STATUSES.map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
            </select>
          </Field>
          <Field label="Capacity" hint="Attendees; empty = no limit">
            <input className={inputCls} inputMode="numeric" value={form.capacity}
              onChange={e => set({ capacity: e.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label="Max group size">
            <input className={inputCls} inputMode="numeric" value={String(form.settings.maxGroupSize)}
              onChange={e => setS({ maxGroupSize: parseInt(e.target.value.replace(/\D/g, '') || '0', 10) })} />
          </Field>
          <Field label="Number prefix" hint={`e.g. ${form.settings.registrationPrefix || 'OPC27'}-0001`}>
            <input className={`${inputCls} font-mono`} value={form.settings.registrationPrefix}
              onChange={e => setS({ registrationPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
          </Field>
        </div>
      </Section>

      <Section title="Prices (per attendee, USD)"
        hint="The price is the one for the day someone registers, and is locked on their registration. Periods must not overlap. Virtual attendees in a group pay the virtual price.">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="pb-2 font-medium">From</th><th className="pb-2 font-medium">To</th>
              <th className="pb-2 font-medium">Single</th><th className="pb-2 font-medium">Group (each)</th>
              <th className="pb-2 font-medium">Virtual</th><th />
            </tr>
          </thead>
          <tbody>
            {form.prices.map((r, i) => (
              <tr key={i}>
                <td className="pr-2 pb-2"><input type="date" className={inputCls} value={r.from} onChange={e => setPrice(i, { from: e.target.value })} /></td>
                <td className="pr-2 pb-2"><input type="date" className={inputCls} value={r.to} onChange={e => setPrice(i, { to: e.target.value })} /></td>
                {(['single', 'group', 'virtual'] as const).map(k => (
                  <td key={k} className="pr-2 pb-2">
                    <input className={inputCls} inputMode="decimal" placeholder="0.00" value={r[k]}
                      onChange={e => setPrice(i, { [k]: e.target.value } as Partial<PriceRow>)} />
                  </td>
                ))}
                <td className="pb-2">
                  <button type="button" onClick={() => set({ prices: form.prices.filter((_, j) => j !== i) })}
                    className="px-2 py-1 text-xs border border-red-200 text-red-600 rounded bg-white hover:bg-red-50">✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center gap-4">
          <button type="button" onClick={addMonth}
            className="px-3 py-1.5 text-xs border rounded bg-white hover:bg-slate-50">+ Add next month</button>
          {pricePreview?.problems.length
            ? <span className="text-xs text-red-600">{pricePreview.problems.join(' ')}</span>
            : pricePreview?.current
              ? <span className="text-xs text-emerald-700">
                  Today: single {formatCents(pricePreview.current.singleCents)}, group {formatCents(pricePreview.current.groupCents)}, virtual {formatCents(pricePreview.current.virtualCents)}
                </span>
              : <span className="text-xs text-amber-700">No price covers today, so registration can't be priced today.</span>}
        </div>
      </Section>

      <Section title="Meals (in-person attendees choose these)"
        hint="Renaming a meal keeps attendees' choices. Removing one after people have registered drops it from their choices.">
        <div className="space-y-2">
          {form.meals.map((m, i) => (
            <div key={m.id} className="flex gap-2 items-center">
              <input type="date" className={`${inputCls} w-44`} value={m.day} onChange={e => setMeal(i, { day: e.target.value })} />
              <input className={`${inputCls} flex-1`} placeholder="Breakfast" value={m.label}
                onChange={e => setMeal(i, { label: e.target.value })} />
              <button type="button" onClick={() => moveMeal(i, -1)} className="px-2 py-1 text-xs border rounded bg-white hover:bg-slate-50">↑</button>
              <button type="button" onClick={() => moveMeal(i, 1)} className="px-2 py-1 text-xs border rounded bg-white hover:bg-slate-50">↓</button>
              <button type="button" onClick={() => set({ meals: form.meals.filter((_, j) => j !== i) })}
                className="px-2 py-1 text-xs border border-red-200 text-red-600 rounded bg-white hover:bg-red-50">✕</button>
            </div>
          ))}
          <div className="flex gap-2">
            <button type="button" onClick={addMeal} className="px-3 py-1.5 text-xs border rounded bg-white hover:bg-slate-50">+ Add meal</button>
            {form.meals.length === 0 && form.startDate && form.endDate && (
              <button type="button" onClick={() => set({ meals: defaultMeals(form.startDate, form.endDate) })}
                className="px-3 py-1.5 text-xs border rounded bg-white hover:bg-slate-50">
                Use the usual meals (day 1: breakfast, lunch, dinner; day 2: breakfast, lunch)
              </button>
            )}
          </div>
        </div>
      </Section>

      <Section title="Sponsorships (USD)"
        hint="Choices on the sponsorship sign-up form (/conference/sponsorships). A change affects new sign-ups only. Remove every row to close the form.">
        <div className="space-y-2">
          {form.sponsors.map((r, i) => (
            <div key={r.id} className="flex gap-2 items-center">
              <input className={`${inputCls} flex-1`} placeholder="Gold Sponsorship" value={r.name}
                onChange={e => setSponsor(i, { name: e.target.value })} />
              <input className={`${inputCls} max-w-36`} inputMode="decimal" placeholder="0.00" value={r.price}
                onChange={e => setSponsor(i, { price: e.target.value })} />
              <button type="button" onClick={() => set({ sponsors: form.sponsors.filter((_, j) => j !== i) })}
                className="px-2 py-1 text-xs border border-red-200 text-red-600 rounded bg-white hover:bg-red-50">✕</button>
            </div>
          ))}
          <button type="button"
            onClick={() => set({ sponsors: [...form.sponsors, { id: `level-${Math.random().toString(36).slice(2, 7)}`, name: '', price: '' }] })}
            className="px-3 py-1.5 text-xs border rounded bg-white hover:bg-slate-50">+ Add sponsorship</button>
        </div>
      </Section>

      <Section title="Payment" hint="Shown on invoices and in confirmation emails. Credit card (Clover) will be added later.">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Payment due (days after registering)">
            <input className={inputCls} inputMode="numeric" value={String(form.settings.paymentDueDays)}
              onChange={e => setS({ paymentDueDays: parseInt(e.target.value.replace(/\D/g, '') || '0', 10) })} />
          </Field>
          <Field label="…but no later than" hint="Leave empty for no final date">
            <input type="date" className={inputCls} value={form.settings.paymentDueBy}
              onChange={e => setS({ paymentDueBy: e.target.value })} />
          </Field>
          <Field label="Checks payable to">
            <input className={inputCls} value={form.settings.checkPayableTo} onChange={e => setS({ checkPayableTo: e.target.value })} />
          </Field>
          <Field label="Mail checks to">
            <textarea className={inputCls} rows={3} value={form.settings.checkMailingAddress}
              onChange={e => setS({ checkMailingAddress: e.target.value })} />
          </Field>
          <div className="col-span-2">
            <Field label="Wire transfer instructions" hint="Bank name, account name, account and routing numbers, SWIFT. The registration number is added as the reference.">
              <textarea className={inputCls} rows={4} value={form.settings.wireInstructions}
                onChange={e => setS({ wireInstructions: e.target.value })} />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="Invoice and receipt details">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Company name">
            <input className={inputCls} value={form.settings.invoiceCompany} onChange={e => setS({ invoiceCompany: e.target.value })} />
          </Field>
          <Field label="Tax ID (optional)">
            <input className={inputCls} value={form.settings.invoiceTaxId} onChange={e => setS({ invoiceTaxId: e.target.value })} />
          </Field>
          <Field label="Address">
            <textarea className={inputCls} rows={3} value={form.settings.invoiceAddress}
              onChange={e => setS({ invoiceAddress: e.target.value })} />
          </Field>
          <div className="space-y-4">
            <Field label="Email">
              <input className={inputCls} value={form.settings.invoiceEmail} onChange={e => setS({ invoiceEmail: e.target.value })} />
            </Field>
            <Field label="Phone">
              <input className={inputCls} value={form.settings.invoicePhone} onChange={e => setS({ invoicePhone: e.target.value })} />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="Proceedings">
        <div className="grid grid-cols-3 gap-4">
          <Field label="Access length (months)" hint="For paid registrants, from the day proceedings are published">
            <input className={inputCls} inputMode="numeric" value={String(form.settings.proceedingsAccessMonths)}
              onChange={e => setS({ proceedingsAccessMonths: parseInt(e.target.value.replace(/\D/g, '') || '0', 10) })} />
          </Field>
        </div>
      </Section>

      <div className="flex gap-3">
        <button onClick={onSave} disabled={saving}
          className="px-5 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700 disabled:opacity-50">
          {saving ? 'Saving…' : isEdit ? 'Update event' : 'Create event'}
        </button>
        <button onClick={onCancel}
          className="px-5 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-50">
          Cancel
        </button>
      </div>
    </div>
  );
}
