'use client';
// app/admin/registrations/page.tsx
// Conference registrations (stage 3): list per event, payments and refunds,
// cancel / replace / edit attendees, invoices and receipts (PDF), emails,
// history. Changes go through the conferenceRegistrationAdmin mutation so
// the server keeps the history and sends the emails.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '@/amplify/data/resource';
import { useMessage } from '@/lib/utils';
import { formatCents, dollarsToCents, parseMeals, type Meal } from '@/amplify/shared/conferenceEvent';
import {
  paymentSummary, PAYMENT_STATUS_LABEL, type Payment, type PaymentStatus,
} from '@/amplify/shared/registration';

const client = generateClient<Schema>({ authMode: 'userPool' });

type EventRec = Schema['ConferenceEvent']['type'];
type RegRec = Schema['Registration']['type'];
type AttRec = Schema['Attendee']['type'];

const todayYmd = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function list<X>(raw: unknown): X[] {
  if (typeof raw !== 'string') return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}
const name = (a: { firstName?: string | null; lastName?: string | null }) => `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim();
const contactName = (r: RegRec) => `${r.contactFirstName ?? ''} ${r.contactLastName ?? ''}`.trim();
const isSponsor = (r: RegRec) => r.type === 'sponsor';
const cityLine = (r: RegRec) =>
  [r.contactCity, [r.contactState, r.contactZip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const money = (r: RegRec) => paymentSummary(r.totalCents ?? 0, list<Payment>(r.payments));
const signed = (c: number) => (c < 0 ? `-${formatCents(-c)}` : formatCents(c));

async function call(action: string, input: Record<string, unknown>) {
  const { data, errors } = await client.mutations.conferenceRegistrationAdmin({ action, input: JSON.stringify(input) });
  if (errors?.length) throw new Error(errors[0].message);
  let r: unknown = data;
  for (let i = 0; i < 2 && typeof r === 'string'; i++) r = JSON.parse(r);
  const res = r as { ok: boolean; error?: string; warning?: string | null; [k: string]: unknown };
  if (!res?.ok) throw new Error(res?.error ?? 'No response');
  return res;
}

async function listAll<T>(fetchPage: (nextToken?: string | null) => Promise<{ data: T[]; nextToken?: string | null }>) {
  const out: T[] = [];
  let next: string | null | undefined;
  do {
    const r = await fetchPage(next);
    out.push(...r.data);
    next = r.nextToken;
  } while (next);
  return out;
}

const STATUS_STYLE: Record<PaymentStatus, string> = {
  pending: 'bg-amber-50 text-amber-800', partial: 'bg-blue-50 text-blue-800', paid: 'bg-green-50 text-green-800',
  overpaid: 'bg-purple-50 text-purple-800', refunded: 'bg-slate-100 text-slate-700', none: 'bg-slate-100 text-slate-700',
};

const btn = 'px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-50';
const btnPrimary = `${btn} bg-blue-700 text-white hover:bg-blue-800`;
const btnPlain = `${btn} bg-white border border-slate-300 text-slate-700 hover:bg-slate-50`;
const btnDanger = `${btn} bg-white border border-red-300 text-red-700 hover:bg-red-50`;
const input = 'border border-slate-300 rounded px-2 py-1.5 text-sm w-full';

// ─────────────────────────────────────────────────────────────────────────────

export default function RegistrationsAdmin() {
  const { message, showMessage } = useMessage();
  const [events, setEvents] = useState<EventRec[]>([]);
  const [eventId, setEventId] = useState('');
  const [regs, setRegs] = useState<RegRec[]>([]);
  const [atts, setAtts] = useState<AttRec[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    listAll<EventRec>(t => client.models.ConferenceEvent.list({ limit: 100, nextToken: t }))
      .then(evs => {
        const sorted = [...evs].sort((a, b) => b.startDate.localeCompare(a.startDate));
        setEvents(sorted);
        const pick = sorted.find(e => e.status === 'open') ?? sorted[0];
        if (pick) setEventId(pick.eventId); else setLoading(false);
      })
      .catch(e => { showMessage(`❌ ${(e as Error).message}`); setLoading(false); });
  }, []);

  const reload = useCallback(async () => {
    if (!eventId) return;
    setLoading(true);
    try {
      const [r, a] = await Promise.all([
        listAll<RegRec>(t => client.models.Registration.listRegistrationByEventId({ eventId }, { limit: 1000, nextToken: t })),
        listAll<AttRec>(t => client.models.Attendee.listAttendeeByEventId({ eventId }, { limit: 1000, nextToken: t })),
      ]);
      setRegs(r.sort((x, y) => (y.number ?? '').localeCompare(x.number ?? '')));
      setAtts(a);
    } catch (e) {
      showMessage(`❌ Could not load registrations: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [eventId]);
  useEffect(() => { reload(); }, [reload]);

  const event = events.find(e => e.eventId === eventId);
  const meals = useMemo(() => parseMeals(event?.meals), [event]);
  const attsByReg = useMemo(() => {
    const m = new Map<string, AttRec[]>();
    for (const a of atts) m.set(a.registrationId, [...(m.get(a.registrationId) ?? []), a]);
    return m;
  }, [atts]);

  const stats = useMemo(() => {
    const live = regs.filter(r => r.status !== 'cancelled' && !r.isTest);
    const liveIds = new Set(live.map(r => r.id));
    const people = atts.filter(a => a.status === 'active' && liveIds.has(a.registrationId));
    let billed = 0, paid = 0, due = 0;
    for (const r of regs.filter(r => !r.isTest)) {
      const m = money(r);
      billed += r.totalCents ?? 0; paid += m.netPaidCents; due += Math.max(0, m.balanceCents);
    }
    return {
      registrations: live.filter(r => !isSponsor(r)).length,
      sponsors: live.filter(isSponsor).length,
      inPerson: people.filter(a => a.attendance !== 'virtual').length,
      virtual: people.filter(a => a.attendance === 'virtual').length,
      billed, paid, due,
      tests: regs.filter(r => r.isTest).length,
    };
  }, [regs, atts]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const today = todayYmd();
    return regs.filter(r => {
      const m = money(r);
      if (filter === 'unpaid' && !(r.status !== 'cancelled' && m.balanceCents > 0)) return false;
      if (filter === 'overdue' && !(r.status !== 'cancelled' && m.balanceCents > 0 && (r.dueDate ?? '') < today)) return false;
      if (filter === 'paid' && m.status !== 'paid') return false;
      if (filter === 'cancelled' && r.status !== 'cancelled') return false;
      if (filter === 'test' && !r.isTest) return false;
      if (filter === 'sponsors' && !isSponsor(r)) return false;
      if (!q) return true;
      const hay = [r.number, contactName(r), r.contactEmail, r.contactCompany, r.sponsorLevel,
        ...(attsByReg.get(r.id) ?? []).flatMap(a => [name(a), a.email, a.company])].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [regs, attsByReg, search, filter]);

  function saveCsv(what: string, rows: string[][]) {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const csv = rows.map(r => r.map(esc).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = `${eventId}-${what}-${todayYmd()}.csv`; link.click();
    URL.revokeObjectURL(url);
  }

  function exportSponsors() {
    const rows = regs.filter(r => isSponsor(r) && r.status !== 'cancelled').map(r => [
      r.number, r.isTest ? 'TEST' : '', r.sponsorLevel ?? '', ((r.totalCents ?? 0) / 100).toFixed(2),
      r.contactFirstName ?? '', r.contactLastName ?? '', r.contactJobTitle ?? '', r.contactCompany ?? '',
      r.contactAddress ?? '', r.contactCity ?? '', r.contactState ?? '', r.contactZip ?? '', r.contactCountry ?? '',
      r.contactEmail ?? '', r.contactPhone ?? '', r.priceDate ?? '', r.dueDate ?? '', r.paymentMethod ?? '',
      PAYMENT_STATUS_LABEL[money(r).status],
    ]);
    saveCsv('sponsors', [['Number', 'Test', 'Sponsorship', 'Amount', 'First name', 'Last name', 'Job title', 'Company',
      'Address', 'City', 'State', 'Zip', 'Country', 'Email', 'Phone', 'Signed up', 'Due', 'Method', 'Payment'], ...rows]);
  }

  function exportCsv() {
    const regById = new Map(regs.map(r => [r.id, r]));
    const mealLabel = (id: string) => {
      const m = meals.find(x => x.id === id);
      return m ? `${m.day} ${m.label}` : id;
    };
    const rows = atts
      .filter(a => a.status === 'active' && regById.get(a.registrationId)?.status !== 'cancelled')
      .map(a => {
        const r = regById.get(a.registrationId)!;
        return [
          a.number ?? '', r.isTest ? 'TEST' : '', a.firstName ?? '', a.lastName ?? '', a.email, a.company ?? '',
          a.jobTitle ?? '', a.country ?? '', a.phone ?? '', a.attendance === 'virtual' ? 'virtual' : 'in person',
          a.badgeName ?? '', list<string>(a.meals).map(mealLabel).join('; '), a.dietary ?? '', a.accessibility ?? '',
          PAYMENT_STATUS_LABEL[money(r).status],
          r.contactAddress ?? '', r.contactCity ?? '', r.contactState ?? '', r.contactZip ?? '', r.contactCountry ?? '',
        ];
      });
    const head = ['Number', 'Test', 'First name', 'Last name', 'Email', 'Company', 'Job title', 'Country', 'Phone',
      'Attendance', 'Badge name', 'Meals', 'Dietary', 'Accessibility', 'Payment',
      'Billing address', 'Billing city', 'Billing state', 'Billing zip', 'Billing country'];
    saveCsv('attendees', [head, ...rows]);
  }

  async function checkReminders() {
    try {
      const r = await call('runReminders', { dryRun: true });
      const planned = (r.planned as { number: string; email: string; reminder: string }[]) ?? [];
      showMessage(planned.length
        ? `Reminders due today (${r.today}): ${planned.map(p => `${p.number} (${p.reminder})`).join(', ')}. They go out automatically at 9am Central.`
        : `No payment reminders are due today (${r.today}).`);
    } catch (e) { showMessage(`❌ ${(e as Error).message}`); }
  }

  const open = regs.find(r => r.id === openId);

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold mr-auto">Registrations</h1>
        <select value={eventId} onChange={e => { setEventId(e.target.value); setOpenId(null); }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm">
          {events.map(e => <option key={e.eventId} value={e.eventId}>{e.name} ({e.eventId}, {e.status})</option>)}
        </select>
      </div>

      {message && <div className="px-4 py-2 rounded-lg bg-slate-100 text-sm">{message}</div>}

      {open ? (
        <Detail
          reg={open} attendees={attsByReg.get(open.id) ?? []} meals={meals}
          onBack={() => setOpenId(null)}
          onChanged={async (msg) => { showMessage(msg); await reload(); }}
          onError={msg => showMessage(`❌ ${msg}`)}
          onDeleted={async () => { setOpenId(null); showMessage('✅ Test registration deleted.'); await reload(); }}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-7 gap-3">
            {[
              ['Registrations', String(stats.registrations)],
              ['Sponsors', String(stats.sponsors)],
              ['In person', String(stats.inPerson)],
              ['Virtual', String(stats.virtual)],
              ['Billed', formatCents(stats.billed)],
              ['Received', formatCents(stats.paid)],
              ['Outstanding', formatCents(stats.due)],
            ].map(([k, v]) => (
              <div key={k} className="border rounded-xl bg-white p-3 shadow-sm">
                <div className="text-xs text-slate-500">{k}</div>
                <div className="text-lg font-bold">{v}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 -mt-2">
            Totals leave out cancelled registrations (for head counts) and test registrations{stats.tests ? ` (${stats.tests} test)` : ''}.
          </p>

          <div className="flex flex-wrap gap-2 items-center">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search number, name, email, company"
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm w-72" />
            <select value={filter} onChange={e => setFilter(e.target.value)} className="border border-slate-300 rounded-lg px-3 py-2 text-sm">
              <option value="all">All</option>
              <option value="unpaid">Balance due</option>
              <option value="overdue">Overdue</option>
              <option value="paid">Paid</option>
              <option value="cancelled">Cancelled</option>
              <option value="sponsors">Sponsors</option>
              <option value="test">Test</option>
            </select>
            <div className="ml-auto flex gap-2">
              <button onClick={checkReminders} className={btnPlain}>Reminders due today</button>
              <button onClick={exportCsv} className={btnPlain}>Export attendees (CSV)</button>
              <button onClick={exportSponsors} className={btnPlain}>Export sponsors (CSV)</button>
              <button onClick={reload} className={btnPlain}>Refresh</button>
            </div>
          </div>

          <div className="border rounded-xl overflow-x-auto shadow-sm bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b text-left">
                <tr>
                  {['Number', 'Contact', 'Type', 'People', 'Total', 'Balance', 'Due', 'Status'].map(h =>
                    <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y">
                {loading ? (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-400">Loading…</td></tr>
                ) : shown.length === 0 ? (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-400">No registrations.</td></tr>
                ) : shown.map(r => {
                  const m = money(r);
                  const people = (attsByReg.get(r.id) ?? []).filter(a => a.status === 'active').length;
                  const overdue = r.status !== 'cancelled' && m.balanceCents > 0 && (r.dueDate ?? '') < todayYmd();
                  return (
                    <tr key={r.id} onClick={() => setOpenId(r.id)} className="hover:bg-slate-50 cursor-pointer">
                      <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                        {r.number}
                        {r.isTest && <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-orange-100 text-orange-800">TEST</span>}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{contactName(r)}</div>
                        <div className="text-xs text-slate-500">{r.contactCompany} · {r.contactEmail}</div>
                      </td>
                      <td className="px-3 py-2 capitalize">
                        {isSponsor(r) ? <><span className="text-xs px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-800">Sponsor</span> {r.sponsorLevel}</> : r.type}
                      </td>
                      <td className="px-3 py-2">{isSponsor(r) ? '—' : people}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{formatCents(r.totalCents ?? 0)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{signed(m.balanceCents)}</td>
                      <td className={`px-3 py-2 whitespace-nowrap ${overdue ? 'text-red-700 font-semibold' : ''}`}>{r.dueDate}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {r.status === 'cancelled'
                          ? <span className="text-xs px-2 py-0.5 rounded bg-red-50 text-red-700">Cancelled</span>
                          : <span className={`text-xs px-2 py-0.5 rounded ${STATUS_STYLE[m.status]}`}>{PAYMENT_STATUS_LABEL[m.status]}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ── One registration ─────────────────────────────────────────────────────────

type DetailProps = {
  reg: RegRec; attendees: AttRec[]; meals: Meal[];
  onBack: () => void;
  onChanged: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
  onDeleted: () => Promise<void>;
};

type Modal =
  | { kind: 'payment' | 'refund' }
  | { kind: 'cancelReg' }
  | { kind: 'cancelAtt'; a: AttRec }
  | { kind: 'reactivateReg' }
  | { kind: 'reactivateAtt'; a: AttRec }
  | { kind: 'replace'; a: AttRec }
  | { kind: 'editAtt'; a: AttRec }
  | { kind: 'editReg' }
  | { kind: 'delete' }
  | null;

function Detail({ reg, attendees, meals, onBack, onChanged, onError, onDeleted }: DetailProps) {
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [notes, setNotes] = useState(reg.notes ?? '');
  useEffect(() => setNotes(reg.notes ?? ''), [reg.id, reg.notes]);

  const m = money(reg);
  const payments = list<Payment>(reg.payments);
  const history = list<{ at: string; by: string; action: string }>(reg.history);
  const cancelled = reg.status === 'cancelled';
  const sponsor = isSponsor(reg);   // no attendees; invoiced by hand
  const noun = sponsor ? 'sponsorship' : 'registration';
  const sorted = [...attendees].sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1));
  // Who comes back if the whole registration is reinstated (same rule as the server).
  const cancelledAtts = attendees.filter(a => a.status === 'cancelled');
  const flagged = cancelledAtts.filter(a => a.cancelledWithRegistration === true);
  const comingBack = flagged.length ? flagged : cancelledAtts;

  async function run(action: string, input: Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      const r = await call(action, input);
      setModal(null);
      if (action === 'deleteTest') { await onDeleted(); return; }
      await onChanged(r.warning ? `⚠️ ${r.warning}` : `✅ ${done}`);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function download(kind: 'invoice' | 'receipt') {
    setBusy(true);
    try {
      const r = await call('pdf', { registrationId: reg.id, kind });
      const bytes = Uint8Array.from(atob(String(r.base64)), c => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url; link.download = String(r.filename); link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="text-sm text-blue-700 hover:underline">← All registrations</button>

      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold font-mono">{reg.number}</h2>
        {reg.isTest && <span className="text-xs px-2 py-0.5 rounded bg-orange-100 text-orange-800">TEST</span>}
        {cancelled
          ? <span className="text-xs px-2 py-0.5 rounded bg-red-50 text-red-700">Cancelled</span>
          : <span className={`text-xs px-2 py-0.5 rounded ${STATUS_STYLE[m.status]}`}>{PAYMENT_STATUS_LABEL[m.status]}</span>}
        <span className="text-sm text-slate-500 capitalize">{sponsor ? reg.sponsorLevel : reg.type} · {sponsor ? 'signed up' : 'registered'} {reg.priceDate} · {reg.paymentMethod}</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {!sponsor && <button disabled={busy} onClick={() => download('invoice')} className={btnPlain}>Download invoice</button>}
        <button disabled={busy || !payments.length} onClick={() => download('receipt')} className={btnPlain}>Download receipt</button>
        {!sponsor && <button disabled={busy} onClick={() => run('resendInvoice', { registrationId: reg.id }, `Invoice emailed to ${reg.contactEmail}.`)} className={btnPlain}>Email invoice</button>}
        <button disabled={busy || cancelled}
          onClick={() => confirm(sponsor ? 'Send the confirmation email again to the sponsor?' : 'Send the confirmation emails again to the contact and every attendee?')
            && run('resendConfirmation', { registrationId: reg.id }, 'Confirmation emails sent.')}
          className={btnPlain}>Resend confirmation{sponsor ? '' : 's'}</button>
        <button disabled={busy}
          onClick={() => confirm(reg.isTest ? 'Mark this as a real registration?' : 'Mark this as a test registration? It will be left out of totals and reminders, and can then be deleted.')
            && run('updateRegistration', { registrationId: reg.id, fields: { isTest: !reg.isTest } }, reg.isTest ? 'Marked as real.' : 'Marked as test.')}
          className={btnPlain}>{reg.isTest ? 'Mark as real' : 'Mark as test'}</button>
        {!cancelled && <button disabled={busy} onClick={() => setModal({ kind: 'cancelReg' })} className={btnDanger}>Cancel {noun}</button>}
        {cancelled && <button disabled={busy} onClick={() => setModal({ kind: 'reactivateReg' })} className={btnPrimary}>Reactivate {noun}</button>}
        {reg.isTest && <button disabled={busy} onClick={() => setModal({ kind: 'delete' })} className={btnDanger}>Delete test</button>}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <section className="border rounded-xl p-4 bg-white shadow-sm space-y-1 text-sm">
          <div className="flex items-center">
            <h3 className="font-semibold mr-auto">Contact (billing)</h3>
            <button onClick={() => setModal({ kind: 'editReg' })} className="text-xs text-blue-700 hover:underline">Edit</button>
          </div>
          <div className="font-medium">{contactName(reg)}</div>
          <div>{reg.contactJobTitle}{reg.contactJobTitle && reg.contactCompany ? ', ' : ''}{reg.contactCompany}</div>
          {reg.contactAddress && <div>{reg.contactAddress}</div>}
          <div>{[cityLine(reg), reg.contactCountry].filter(Boolean).join(', ')}</div>
          <div>{reg.contactEmail}</div>
          <div>{reg.contactPhone}</div>
        </section>

        <section className="border rounded-xl p-4 bg-white shadow-sm text-sm space-y-2">
          <h3 className="font-semibold">Money</h3>
          <table className="w-full">
            <tbody>
              <tr><td>Total</td><td className="text-right font-semibold">{formatCents(reg.totalCents ?? 0)}</td></tr>
              <tr><td>Paid</td><td className="text-right">{formatCents(m.paidCents)}</td></tr>
              {m.refundedCents > 0 && <tr><td>Refunded</td><td className="text-right">{formatCents(m.refundedCents)}</td></tr>}
              <tr><td>{m.balanceCents < 0 ? 'Refund due' : 'Balance'}</td><td className="text-right font-semibold">{formatCents(Math.abs(m.balanceCents))}</td></tr>
              <tr><td>Due date</td><td className="text-right">{reg.dueDate}</td></tr>
            </tbody>
          </table>
          <div className="flex gap-2 pt-1">
            <button disabled={busy} onClick={() => setModal({ kind: 'payment' })} className={btnPrimary}>Record payment</button>
            <button disabled={busy || m.netPaidCents <= 0} onClick={() => setModal({ kind: 'refund' })} className={btnPlain}>Record refund</button>
          </div>
          {payments.length > 0 && (
            <table className="w-full text-xs mt-2">
              <tbody className="divide-y">
                {payments.map(p => (
                  <tr key={p.id}>
                    <td className="py-1">{p.date}</td>
                    <td className="py-1">{p.kind === 'refund' ? 'Refund' : 'Payment'} · {p.method}{p.reference ? ` · ${p.reference}` : ''}</td>
                    <td className="py-1 text-right">{p.kind === 'refund' ? '-' : ''}{formatCents(p.cents)}</td>
                    <td className="py-1 text-right">
                      <button disabled={busy}
                        onClick={() => confirm('Remove this entry? Use this only to correct a mistake. No email is sent.')
                          && run('removePayment', { registrationId: reg.id, paymentId: p.id }, 'Entry removed.')}
                        className="text-red-600 hover:underline">remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {!sponsor && <section className="border rounded-xl bg-white shadow-sm overflow-x-auto">
        <h3 className="font-semibold text-sm px-4 pt-3">Attendees</h3>
        <table className="w-full text-sm mt-2">
          <thead className="bg-slate-50 border-y text-left">
            <tr>{['Name', 'Attendance', 'Meals', 'Price', 'Status', ''].map(h => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y">
            {sorted.map(a => {
              const active = a.status === 'active';
              const chosen = new Set(list<string>(a.meals));
              return (
                <tr key={a.id} className={active ? '' : 'text-slate-400'}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{name(a)}{a.badgeName ? <span className="text-xs text-slate-500"> (badge: {a.badgeName})</span> : null}</div>
                    <div className="text-xs">{a.email} · {a.company}{a.jobTitle ? ` · ${a.jobTitle}` : ''}</div>
                    {(a.dietary || a.accessibility) && (
                      <div className="text-xs text-amber-700">{[a.dietary && `Diet: ${a.dietary}`, a.accessibility && `Access: ${a.accessibility}`].filter(Boolean).join(' · ')}</div>
                    )}
                  </td>
                  <td className="px-3 py-2">{a.attendance === 'virtual' ? 'Virtual' : 'In person'}</td>
                  <td className="px-3 py-2 text-xs">{a.attendance === 'virtual' ? '—' : `${meals.filter(x => chosen.has(x.id)).length} of ${meals.length}`}</td>
                  <td className="px-3 py-2">{formatCents(a.priceCents ?? 0)}</td>
                  <td className="px-3 py-2 capitalize">{a.status}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                    {active && <>
                      <button onClick={() => setModal({ kind: 'editAtt', a })} className="text-xs text-blue-700 hover:underline">Edit</button>
                      <button onClick={() => setModal({ kind: 'replace', a })} className="text-xs text-blue-700 hover:underline">Replace</button>
                      <button onClick={() => setModal({ kind: 'cancelAtt', a })} className="text-xs text-red-700 hover:underline">Cancel</button>
                    </>}
                    {a.status === 'cancelled' && !cancelled && (
                      <button onClick={() => setModal({ kind: 'reactivateAtt', a })} className="text-xs text-green-700 hover:underline">Reactivate</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>}

      <div className="grid md:grid-cols-2 gap-4">
        <section className="border rounded-xl p-4 bg-white shadow-sm space-y-2">
          <h3 className="font-semibold text-sm">Office notes</h3>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={5} className={input}
            placeholder="Only admins see these." />
          <button disabled={busy || notes === (reg.notes ?? '')}
            onClick={() => run('updateRegistration', { registrationId: reg.id, fields: { notes } }, 'Notes saved.')}
            className={btnPlain}>Save notes</button>
        </section>
        <section className="border rounded-xl p-4 bg-white shadow-sm">
          <h3 className="font-semibold text-sm mb-2">History</h3>
          <ul className="text-xs space-y-1.5 max-h-56 overflow-y-auto">
            {[...history].reverse().map((h, i) => (
              <li key={i}>
                <span className="text-slate-500">{new Date(h.at).toLocaleString()} · {h.by}</span><br />{h.action}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {modal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 shadow-xl space-y-4 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            {(modal.kind === 'payment' || modal.kind === 'refund') && (
              <PaymentForm reg={reg} refund={modal.kind === 'refund'} busy={busy} onCancel={() => setModal(null)}
                onSubmit={v => run(modal.kind === 'refund' ? 'recordRefund' : 'recordPayment', { registrationId: reg.id, ...v },
                  modal.kind === 'refund' ? 'Refund recorded.' : v.notify ? `Payment recorded; receipt emailed to ${reg.contactEmail}.` : 'Payment recorded.')} />
            )}
            {modal.kind === 'cancelReg' && (
              <CancelForm title={`Cancel ${reg.number}`} submitLabel={`Cancel ${noun}`} defaultCents={0} busy={busy} onCancel={() => setModal(null)}
                notifyLabel={sponsor ? 'Email the sponsor' : undefined}
                help={sponsor ? `Enter what is still owed: 0 for no charge, or a cancellation fee. Paid so far: ${formatCents(m.netPaidCents)}.` : `All ${attendees.filter(a => a.status === 'active').length} active attendee(s) are cancelled. Enter what is still owed: 0 for no charge, or a cancellation fee. Paid so far: ${formatCents(m.netPaidCents)}.`}
                onSubmit={v => run('cancelRegistration', { registrationId: reg.id, ...v }, sponsor ? 'Sponsorship cancelled.' : 'Registration cancelled.')} />
            )}
            {modal.kind === 'cancelAtt' && (
              <CancelForm title={`Cancel ${name(modal.a)}`} submitLabel="Cancel attendee" busy={busy} onCancel={() => setModal(null)}
                defaultCents={Math.max(0, (reg.totalCents ?? 0) - (modal.a.priceCents ?? 0))}
                help={`The rest of the registration stays. The new total is the current total (${formatCents(reg.totalCents ?? 0)}) less this attendee's ${formatCents(modal.a.priceCents ?? 0)}; change it to keep a fee.`}
                onSubmit={v => run('cancelAttendee', { attendeeId: modal.a.id, ...v }, `${name(modal.a)} cancelled.`)} />
            )}
            {modal.kind === 'reactivateReg' && (
              <CancelForm title={`Reactivate ${reg.number}`} submitLabel={`Reactivate ${noun}`} busy={busy} onCancel={() => setModal(null)}
                defaultCents={sponsor ? reg.sponsorPriceCents ?? 0 : comingBack.reduce((t, a) => t + (a.priceCents ?? 0), 0)}
                notifyLabel={sponsor ? 'Email the sponsor' : 'Email the contact (with the updated invoice) and the reinstated attendee(s)'}
                help={sponsor ? `Same number (${reg.number}). The suggested total is the original price; change it if needed. Paid so far: ${formatCents(m.netPaidCents)}.` : `Same number (${reg.number}). Back to active: ${comingBack.map(name).join(', ') || 'nobody'}. The suggested total is their original prices; change it if needed. Paid so far: ${formatCents(m.netPaidCents)}. It will be refused if the event is full or one of them has registered again since.`}
                onSubmit={v => run('reactivateRegistration', { registrationId: reg.id, ...v }, `${reg.number} reactivated.`)} />
            )}
            {modal.kind === 'reactivateAtt' && (
              <CancelForm title={`Reactivate ${name(modal.a)}`} submitLabel="Reactivate attendee" busy={busy} onCancel={() => setModal(null)}
                defaultCents={(reg.totalCents ?? 0) + (modal.a.priceCents ?? 0)}
                notifyLabel="Email the contact (with the updated invoice) and this attendee"
                help={`The suggested total is the current total (${formatCents(reg.totalCents ?? 0)}) plus this attendee's original ${formatCents(modal.a.priceCents ?? 0)}; change it if needed.`}
                onSubmit={v => run('reactivateAttendee', { attendeeId: modal.a.id, ...v }, `${name(modal.a)} reactivated.`)} />
            )}
            {modal.kind === 'replace' && (
              <ReplaceForm old={modal.a} busy={busy} onCancel={() => setModal(null)}
                onSubmit={v => run('replaceAttendee', { attendeeId: modal.a.id, ...v }, `${name(modal.a)} replaced.`)} />
            )}
            {modal.kind === 'editAtt' && (
              <EditAttendeeForm a={modal.a} meals={meals} busy={busy} onCancel={() => setModal(null)}
                onSubmit={fields => run('updateAttendee', { attendeeId: modal.a.id, fields }, 'Attendee saved.')} />
            )}
            {modal.kind === 'editReg' && (
              <EditRegForm reg={reg} busy={busy} onCancel={() => setModal(null)}
                onSubmit={fields => run('updateRegistration', { registrationId: reg.id, fields }, 'Registration saved.')} />
            )}
            {modal.kind === 'delete' && (
              <>
                <h3 className="font-bold">Delete test registration {reg.number}?</h3>
                <p className="text-sm">The registration and its attendees are removed for good. Site accounts that were created stay.</p>
                <div className="flex gap-2">
                  <button disabled={busy} onClick={() => run('deleteTest', { registrationId: reg.id }, '')} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>Delete</button>
                  <button onClick={() => setModal(null)} className={btnPlain}>Keep</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Forms ────────────────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-sm"><span className="text-slate-600">{label}</span>{children}</label>;
}

function Actions({ busy, onCancel, label }: { busy: boolean; onCancel: () => void; label: string }) {
  return (
    <div className="flex gap-2 pt-2">
      <button type="submit" disabled={busy} className={btnPrimary}>{busy ? 'Working…' : label}</button>
      <button type="button" onClick={onCancel} className={btnPlain}>Close</button>
    </div>
  );
}

function PaymentForm({ reg, refund, busy, onCancel, onSubmit }: {
  reg: RegRec; refund: boolean; busy: boolean; onCancel: () => void;
  onSubmit: (v: { cents: number; date: string; method: string; reference: string; notify: boolean }) => void;
}) {
  const m = money(reg);
  const [amount, setAmount] = useState(((refund ? Math.max(0, -m.balanceCents) : Math.max(0, m.balanceCents)) / 100).toFixed(2));
  const [date, setDate] = useState(todayYmd());
  const [method, setMethod] = useState(reg.paymentMethod ?? 'check');
  const [reference, setReference] = useState('');
  const [notify, setNotify] = useState(!refund);
  const [err, setErr] = useState('');
  return (
    <form className="space-y-3" onSubmit={e => {
      e.preventDefault();
      const cents = dollarsToCents(amount);
      if (!cents) { setErr('Enter an amount above zero.'); return; }
      onSubmit({ cents, date, method, reference, notify: !refund && notify });
    }}>
      <h3 className="font-bold">{refund ? 'Record refund' : 'Record payment'}: {reg.number}</h3>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (USD)"><input className={input} value={amount} onChange={e => setAmount(e.target.value)} /></Field>
        <Field label={refund ? 'Date refunded' : 'Date received'}><input type="date" className={input} value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Field label="Method">
          <select className={input} value={method} onChange={e => setMethod(e.target.value)}>
            {['check', 'wire', 'card', 'other'].map(x => <option key={x} value={x}>{x}</option>)}
          </select>
        </Field>
        <Field label={method === 'check' ? 'Check number' : 'Reference'}><input className={input} value={reference} onChange={e => setReference(e.target.value)} /></Field>
      </div>
      {!refund && (
        <label className="flex gap-2 text-sm items-center">
          <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />
          Email a receipt (PDF) to {reg.contactEmail}
        </label>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
      <Actions busy={busy} onCancel={onCancel} label="Save" />
    </form>
  );
}

function CancelForm({ title, help, defaultCents, busy, onCancel, onSubmit, submitLabel, notifyLabel }: {
  title: string; help: string; submitLabel: string; defaultCents: number; busy: boolean; onCancel: () => void;
  notifyLabel?: string;
  onSubmit: (v: { newTotalCents: number; reason: string; notify: boolean }) => void;
}) {
  const [total, setTotal] = useState((defaultCents / 100).toFixed(2));
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [err, setErr] = useState('');
  return (
    <form className="space-y-3" onSubmit={e => {
      e.preventDefault();
      const c = dollarsToCents(total);
      if (c === null) { setErr('Enter an amount (0 for none).'); return; }
      onSubmit({ newTotalCents: c, reason, notify });
    }}>
      <h3 className="font-bold">{title}</h3>
      <p className="text-sm text-slate-600">{help}</p>
      <Field label="New total (USD)"><input className={input} value={total} onChange={e => setTotal(e.target.value)} /></Field>
      <Field label="Reason (kept in history)"><input className={input} value={reason} onChange={e => setReason(e.target.value)} /></Field>
      <label className="flex gap-2 text-sm items-center">
        <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />
        {notifyLabel ?? 'Email the contact and the cancelled attendee(s)'}
      </label>
      {err && <p className="text-sm text-red-700">{err}</p>}
      <Actions busy={busy} onCancel={onCancel} label={submitLabel} />
    </form>
  );
}

function ReplaceForm({ old, busy, onCancel, onSubmit }: {
  old: AttRec; busy: boolean; onCancel: () => void;
  onSubmit: (v: { person: Record<string, string>; notify: boolean }) => void;
}) {
  const [p, setP] = useState<Record<string, string>>({
    firstName: '', lastName: '', email: '', company: old.company ?? '', jobTitle: '', country: old.country ?? '',
    phone: '', badgeName: '', dietary: '', accessibility: '',
  });
  const [notify, setNotify] = useState(true);
  const f = (k: string, label: string) => (
    <Field label={label}><input className={input} value={p[k]} onChange={e => setP({ ...p, [k]: e.target.value })} /></Field>
  );
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSubmit({ person: p, notify }); }}>
      <h3 className="font-bold">Replace {name(old)}</h3>
      <p className="text-sm text-slate-600">The new person takes this place at the same price ({formatCents(old.priceCents ?? 0)}), {old.attendance === 'virtual' ? 'virtually' : 'in person, with all meals'}.</p>
      <div className="grid grid-cols-2 gap-3">
        {f('firstName', 'First name')}{f('lastName', 'Last name')}
        {f('email', 'Company email')}{f('company', 'Company')}
        {f('jobTitle', 'Job title')}{f('country', 'Country')}
        {f('phone', 'Phone')}{f('badgeName', 'Badge name')}
        {f('dietary', 'Dietary needs')}{f('accessibility', 'Accessibility')}
      </div>
      <label className="flex gap-2 text-sm items-center">
        <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />
        Email the contact, {name(old)} and the new attendee
      </label>
      <Actions busy={busy} onCancel={onCancel} label="Replace" />
    </form>
  );
}

function EditAttendeeForm({ a, meals, busy, onCancel, onSubmit }: {
  a: AttRec; meals: Meal[]; busy: boolean; onCancel: () => void;
  onSubmit: (fields: Record<string, unknown>) => void;
}) {
  const [p, setP] = useState<Record<string, string>>({
    firstName: a.firstName ?? '', lastName: a.lastName ?? '', company: a.company ?? '', jobTitle: a.jobTitle ?? '',
    country: a.country ?? '', phone: a.phone ?? '', badgeName: a.badgeName ?? '',
    dietary: a.dietary ?? '', accessibility: a.accessibility ?? '',
  });
  const [chosen, setChosen] = useState<string[]>(list<string>(a.meals));
  const [checkedIn, setCheckedIn] = useState(!!a.checkedIn);
  const f = (k: string, label: string) => (
    <Field label={label}><input className={input} value={p[k]} onChange={e => setP({ ...p, [k]: e.target.value })} /></Field>
  );
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSubmit({ ...p, meals: chosen, checkedIn }); }}>
      <h3 className="font-bold">Edit {name(a)}</h3>
      <p className="text-xs text-slate-500">{a.email}. To change the email, use Replace.</p>
      <div className="grid grid-cols-2 gap-3">
        {f('firstName', 'First name')}{f('lastName', 'Last name')}
        {f('company', 'Company')}{f('jobTitle', 'Job title')}
        {f('country', 'Country')}{f('phone', 'Phone')}
        {f('badgeName', 'Badge name')}{f('dietary', 'Dietary needs')}
      </div>
      {f('accessibility', 'Accessibility')}
      {a.attendance !== 'virtual' && meals.length > 0 && (
        <div className="text-sm space-y-1">
          <div className="text-slate-600">Meals</div>
          {meals.map(meal => (
            <label key={meal.id} className="flex gap-2 items-center">
              <input type="checkbox" checked={chosen.includes(meal.id)}
                onChange={e => setChosen(e.target.checked ? [...chosen, meal.id] : chosen.filter(x => x !== meal.id))} />
              {meal.day} {meal.label}
            </label>
          ))}
        </div>
      )}
      <label className="flex gap-2 text-sm items-center">
        <input type="checkbox" checked={checkedIn} onChange={e => setCheckedIn(e.target.checked)} /> Checked in
      </label>
      <Actions busy={busy} onCancel={onCancel} label="Save" />
    </form>
  );
}

function EditRegForm({ reg, busy, onCancel, onSubmit }: {
  reg: RegRec; busy: boolean; onCancel: () => void;
  onSubmit: (fields: Record<string, unknown>) => void;
}) {
  const [p, setP] = useState<Record<string, string>>({
    contactFirstName: reg.contactFirstName ?? '', contactLastName: reg.contactLastName ?? '',
    contactEmail: reg.contactEmail ?? '', contactCompany: reg.contactCompany ?? '',
    contactAddress: reg.contactAddress ?? '', contactCity: reg.contactCity ?? '',
    contactState: reg.contactState ?? '', contactZip: reg.contactZip ?? '',
    contactJobTitle: reg.contactJobTitle ?? '', contactCountry: reg.contactCountry ?? '',
    contactPhone: reg.contactPhone ?? '', dueDate: reg.dueDate ?? '',
    paymentMethod: reg.paymentMethod ?? 'check', total: ((reg.totalCents ?? 0) / 100).toFixed(2),
  });
  const [err, setErr] = useState('');
  const f = (k: string, label: string, type = 'text') => (
    <Field label={label}><input type={type} className={input} value={p[k]} onChange={e => setP({ ...p, [k]: e.target.value })} /></Field>
  );
  return (
    <form className="space-y-3" onSubmit={e => {
      e.preventDefault();
      const totalCents = dollarsToCents(p.total);
      if (totalCents === null) { setErr('Enter a valid total.'); return; }
      const { total: _t, ...rest } = p;
      onSubmit({ ...rest, totalCents });
    }}>
      <h3 className="font-bold">Edit {reg.number}</h3>
      <div className="grid grid-cols-2 gap-3">
        {f('contactFirstName', 'Contact first name')}{f('contactLastName', 'Contact last name')}
        {f('contactEmail', 'Contact email')}{f('contactCompany', 'Company')}
        {f('contactJobTitle', 'Job title')}{f('contactAddress', 'Company address')}
        {f('contactCity', 'City')}{f('contactState', 'State / province')}
        {f('contactZip', 'Zip / postal code')}{f('contactCountry', 'Country')}
        {f('contactPhone', 'Phone')}{f('dueDate', 'Payment due', 'date')}
        <Field label="Payment method">
          <select className={input} value={p.paymentMethod} onChange={e => setP({ ...p, paymentMethod: e.target.value })}>
            {['check', 'wire', 'card'].map(x => <option key={x} value={x}>{x}</option>)}
          </select>
        </Field>
        {f('total', 'Total (USD)')}
      </div>
      <p className="text-xs text-slate-500">Changing the total doesn&apos;t email anyone{isSponsor(reg) ? '.' : '; use "Email invoice" afterwards if needed.'}</p>
      {err && <p className="text-sm text-red-700">{err}</p>}
      <Actions busy={busy} onCancel={onCancel} label="Save" />
    </form>
  );
}
