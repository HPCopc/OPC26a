'use client';
// Conference registration form (/conference/register). Prices shown here are
// for information; the server (conferenceRegister function) works out the
// real amount from the event's price table when the form is submitted.

import { useEffect, useMemo, useState } from 'react';
import { generateClient } from 'aws-amplify/data';
import { fetchAuthSession } from 'aws-amplify/auth';
import type { Schema } from '@/amplify/data/resource';
import { formatCents, attendeePriceCents, type RegistrationType } from '@/amplify/shared/conferenceEvent';
import {
  type AttendeeInput, type PersonInput, type PaymentMethod, type RegistrationInfo,
  type RegistrationResult, type RegistrationInput,
  emptyAttendee, emptyPerson, registrationProblems, SINGLE_MAX, GROUP_MIN,
} from '@/amplify/shared/registration';
import { useUserProfile } from '@/lib/useUserProfile';

const client = generateClient<Schema>();

type AuthMode = 'apiKey' | 'userPool';

function parse<T>(raw: unknown): T | null {
  let v = raw;
  for (let i = 0; i < 2 && typeof v === 'string'; i++) {
    try { v = JSON.parse(v); } catch { return null; }
  }
  return (v ?? null) as T | null;
}

const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const dateLabel = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

const inputCls = 'w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';

// ─── Small components ─────────────────────────────────────────────────────────

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border border-gray-200 rounded-lg p-5 bg-white space-y-4">
      <h2 className="text-lg font-bold text-gray-900">{title}</h2>
      {children}
    </section>
  );
}

function Text({ label, value, onChange, required, type = 'text', placeholder }: {
  label: string; value: string; onChange: (v: string) => void;
  required?: boolean; type?: string; placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="block text-sm font-medium text-gray-700 mb-1">
        {label}{required && <span className="text-red-600"> *</span>}
      </span>
      <input className={inputCls} type={type} value={value} placeholder={placeholder}
        onChange={e => onChange(e.target.value)} />
    </label>
  );
}

function PersonFields({ p, onChange, requireAll }: {
  p: PersonInput; onChange: (p: PersonInput) => void; requireAll: boolean;
}) {
  const set = (k: keyof PersonInput) => (v: string) => onChange({ ...p, [k]: v });
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <Text label="First name" value={p.firstName} onChange={set('firstName')} required />
      <Text label="Last name" value={p.lastName} onChange={set('lastName')} required />
      <Text label="Email (company address)" type="email" value={p.email} onChange={set('email')} required />
      <Text label="Company" value={p.company} onChange={set('company')} required />
      <Text label="Job title" value={p.jobTitle} onChange={set('jobTitle')} required={requireAll} />
      <Text label="Country" value={p.country} onChange={set('country')} required={requireAll} />
      <Text label="Phone" type="tel" value={p.phone} onChange={set('phone')} />
    </div>
  );
}

// ─── Form ─────────────────────────────────────────────────────────────────────

export default function RegistrationForm({ eventId }: { eventId?: string }) {
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [info, setInfo] = useState<RegistrationInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [type, setType] = useState<RegistrationType>('single');
  const [contact, setContact] = useState<PersonInput>(emptyPerson());
  const [contactAttends, setContactAttends] = useState(true);
  const [attendees, setAttendees] = useState<AttendeeInput[]>([]);
  const [payment, setPayment] = useState<PaymentMethod>('check');
  const [agreed, setAgreed] = useState(false);

  const [problems, setProblems] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<Extract<RegistrationResult, { ok: true }> | null>(null);

  const { status: profileStatus, profile } = useUserProfile();

  // Who is asking: signed-in users (and admins, for draft events) use their login.
  useEffect(() => {
    fetchAuthSession()
      .then(s => setAuthMode(s.tokens ? 'userPool' : 'apiKey'))
      .catch(() => setAuthMode('apiKey'));
  }, []);

  useEffect(() => {
    if (!authMode) return;
    client.queries.conferenceRegistrationInfo({ eventId }, { authMode })
      .then(({ data, errors }) => {
        if (errors?.length) throw new Error(errors[0].message);
        const i = parse<RegistrationInfo>(data);
        if (!i) throw new Error('No response');
        setInfo(i);
        if (i.available) {
          setPayment(i.paymentMethods[0] ?? 'check');
          setAttendees([emptyAttendee('in_person', i.meals.map(m => m.id))]);
        }
      })
      .catch(e => setLoadError((e as Error).message));
  }, [authMode, eventId]);

  // Prefill from a signed-in member's profile.
  useEffect(() => {
    if (profileStatus !== 'ready' || !profile) return;
    const me: PersonInput = {
      firstName: profile.givenName ?? '', lastName: profile.familyName ?? '',
      email: profile.email ?? '', company: profile.companyName ?? '',
      jobTitle: profile.jobTitle ?? '', country: profile.country ?? '', phone: profile.phoneNumber ?? '',
    };
    setContact(c => (c.email ? c : me));
    setAttendees(list => list.map((a, i) => (i === 0 && !a.email ? { ...a, ...me } : a)));
  }, [profileStatus, profile]);

  const allMealIds = useMemo(() => (info?.available ? info.meals.map(m => m.id) : []), [info]);

  if (loadError) {
    return <p className="text-red-700">Registration could not be loaded: {loadError}. Please refresh the page.</p>;
  }
  if (!info) return <p className="text-gray-500">Loading registration…</p>;
  if (!info.available) {
    return (
      <div className="border border-gray-200 rounded-lg p-8 text-center bg-slate-50">
        <p className="text-lg font-semibold text-gray-800">{info.message}</p>
        <p className="text-sm text-gray-600 mt-2">Questions? Email registration@opportunitycrudes.com.</p>
      </div>
    );
  }

  const price = info.price;
  const maxGroup = info.maxGroupSize;

  // ── Type changes reshape the attendee list ──
  function chooseType(t: RegistrationType) {
    setType(t);
    setProblems([]);
    const first = attendees[0] ?? emptyAttendee('in_person', allMealIds);
    const inPerson = (a: AttendeeInput): AttendeeInput =>
      ({ ...a, attendance: 'in_person', meals: a.attendance === 'virtual' || !a.meals.length ? allMealIds : a.meals });
    if (t === 'single') setAttendees((attendees.length ? attendees : [first]).slice(0, SINGLE_MAX).map(inPerson));
    if (t === 'virtual') setAttendees([{ ...first, attendance: 'virtual', meals: [] }]);
    if (t === 'group') {
      // Keep what was typed for the single attendee as the contact.
      const c = contact.email ? contact : {
        firstName: first.firstName, lastName: first.lastName, email: first.email, company: first.company,
        jobTitle: first.jobTitle, country: first.country, phone: first.phone,
      };
      setContact(c);
      const base = contactAttends ? { ...first, ...c } : first;
      const list = [inPerson(base), ...attendees.slice(1).map(inPerson)];
      while (list.length < GROUP_MIN) list.push({ ...emptyAttendee('in_person', allMealIds), company: c.company, country: c.country });
      setAttendees(list);
    }
  }

  // In a group, attendee 1 follows the contact while "I'm attending" is ticked.
  function updateContact(c: PersonInput) {
    setContact(c);
    if (type === 'group' && contactAttends) {
      setAttendees(list => list.map((a, i) => (i === 0 ? { ...a, ...c } : a)));
    }
  }
  function toggleContactAttends(v: boolean) {
    setContactAttends(v);
    setAttendees(list => list.map((a, i) => (i === 0 ? (v ? { ...a, ...contact } : { ...a, ...emptyPerson() }) : a)));
  }

  const setAttendee = (i: number, a: AttendeeInput) => setAttendees(list => list.map((x, j) => (j === i ? a : x)));
  const addAttendee = () => setAttendees(list => [
    ...list, { ...emptyAttendee('in_person', allMealIds), company: contact.company || list[0]?.company || '', country: contact.country || list[0]?.country || '' },
  ]);
  const removeAttendee = (i: number) => setAttendees(list => list.filter((_, j) => j !== i));

  const lineCents = (a: AttendeeInput) => (price ? attendeePriceCents(
    { from: '', to: '', ...price }, type, a.attendance === 'virtual') : 0);
  const totalCents = attendees.reduce((s, a) => s + lineCents(a), 0);

  const payload = (): RegistrationInput => ({
    eventId: info.eventId,
    type,
    contact: type === 'group' ? contact : attendees[0] ?? emptyPerson(),
    attendees,
    paymentMethod: payment,
    agreed,
  });

  async function submit() {
    const p = registrationProblems(payload(), maxGroup);
    setProblems(p);
    if (p.length) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    setSubmitting(true);
    try {
      const { data, errors } = await client.mutations.submitConferenceRegistration(
        { input: JSON.stringify(payload()) }, { authMode: authMode ?? 'apiKey' });
      if (errors?.length) throw new Error(errors[0].message);
      const r = parse<RegistrationResult>(data);
      if (!r) throw new Error('No response');
      if (!r.ok) { setProblems([r.error]); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      setResult(r);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setProblems([`Your registration could not be sent (${(e as Error).message}). Please try again.`]);
    } finally {
      setSubmitting(false);
    }
  }

  // ── Done ──
  if (result) {
    return (
      <div className="space-y-5">
        {result.preview && <PreviewNote />}
        <div className="border border-green-200 bg-green-50 rounded-lg p-6">
          <p className="text-sm font-semibold text-green-800 uppercase tracking-wide">Registration received</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{result.number}</p>
          <p className="text-gray-700 mt-2">
            {result.attendeeCount} attendee{result.attendeeCount > 1 ? 's' : ''} · Total{' '}
            <strong>{formatCents(result.totalCents)}</strong>, due by <strong>{dateLabel(result.dueDate)}</strong>.
          </p>
          <p className="text-sm text-gray-600 mt-2">
            Please quote <strong>{result.number}</strong> with your payment and in any email to us.
            A confirmation and invoice will be emailed to you.
          </p>
        </div>
        <PaymentInstructions method={result.paymentMethod} number={result.number}
          payableTo={result.checkPayableTo} address={result.checkMailingAddress} wire={result.wireInstructions} />
        <p className="text-sm text-gray-600">
          Each person registered can sign in to this website with their email address. New accounts
          receive an email with a temporary password.
        </p>
      </div>
    );
  }

  // ── Form ──
  return (
    <div className="space-y-5">
      {info.preview && <PreviewNote />}

      {problems.length > 0 && (
        <div className="border border-red-200 bg-red-50 rounded-lg p-4 text-sm text-red-800">
          <p className="font-semibold mb-1">Please check the following:</p>
          <ul className="list-disc pl-5 space-y-0.5">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      )}

      {!price && (
        <div className="border border-amber-200 bg-amber-50 rounded-lg p-4 text-sm text-amber-900">
          Registration prices are not available today. Please check back soon or email registration@opportunitycrudes.com.
        </div>
      )}

      <Box title="1. Registration type">
        <div className="grid sm:grid-cols-3 gap-3">
          {([
            { t: 'single',  label: 'Individual', sub: `1 or ${SINGLE_MAX} people, in person`,
              price: price && `${formatCents(price.singleCents)} each` },
            { t: 'group',   label: 'Group', sub: `${GROUP_MIN}–${maxGroup} people, in person, one invoice`,
              price: price && `${formatCents(price.groupCents)} each` },
            { t: 'virtual', label: 'Virtual attendee', sub: 'One person, online',
              price: price && `${formatCents(price.virtualCents)}` },
          ] as const).map(o => (
            <button key={o.t} type="button" onClick={() => chooseType(o.t)}
              className={`text-left border rounded-lg p-4 transition-colors ${type === o.t
                ? 'border-blue-700 ring-2 ring-blue-200 bg-blue-50' : 'border-gray-300 hover:border-gray-400 bg-white'}`}>
              <span className="block font-semibold text-gray-900">{o.label}</span>
              <span className="block text-sm text-gray-600">{o.sub}</span>
              {o.price && <span className="block text-sm font-semibold text-blue-800 mt-2">{o.price}</span>}
            </button>
          ))}
        </div>
        {price && (
          <p className="text-xs text-gray-500">Prices shown are for registrations made by {dateLabel(price.until)}.</p>
        )}
      </Box>

      {type === 'group' && (
        <Box title="2. Contact person">
          <p className="text-sm text-gray-600">Receives the invoice and all registration emails for the group.</p>
          <PersonFields p={contact} onChange={updateContact} requireAll={false} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={contactAttends} onChange={e => toggleContactAttends(e.target.checked)} />
            I am also attending (I am attendee 1)
          </label>
        </Box>
      )}

      <Box title={`${type === 'group' ? 3 : 2}. ${attendees.length > 1 ? 'Attendees' : 'Attendee'}`}>
        {type === 'single' && attendees.length > 1 && (
          <p className="text-sm text-gray-600">Attendee 1 receives the invoice and the registration emails.</p>
        )}
        <div className="space-y-6">
          {attendees.map((a, i) => (
            <div key={i} className={attendees.length > 1 ? 'border-t border-gray-200 pt-4 first:border-0 first:pt-0' : ''}>
              {attendees.length > 1 && (
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-gray-800">Attendee {i + 1}</h3>
                  {((type === 'group' && attendees.length > GROUP_MIN) || (type === 'single' && i > 0)) && (
                    <button type="button" onClick={() => removeAttendee(i)} className="text-sm text-red-700 hover:underline">Remove</button>
                  )}
                </div>
              )}

              {type === 'group' && i === 0 && contactAttends ? (
                <p className="text-sm text-gray-600 mb-3">
                  {contact.firstName || contact.lastName ? `${contact.firstName} ${contact.lastName}` : 'The contact person'} (details above)
                </p>
              ) : (
                <PersonFields p={a} onChange={p => setAttendee(i, { ...a, ...p })} requireAll />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                <Text label="Name on badge (if different)" value={a.badgeName}
                  onChange={v => setAttendee(i, { ...a, badgeName: v })} />
                {a.attendance === 'in_person' && (
                  <Text label="Dietary needs or allergies" value={a.dietary}
                    onChange={v => setAttendee(i, { ...a, dietary: v })} />
                )}
                <Text label="Accessibility needs" value={a.accessibility}
                  onChange={v => setAttendee(i, { ...a, accessibility: v })} />
              </div>

              {a.attendance === 'in_person' && info.meals.length > 0 && (
                <div className="mt-4">
                  <p className="text-sm font-medium text-gray-700 mb-2">Which meals will you attend?</p>
                  <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1">
                    {[...new Set(info.meals.map(m => m.day))].map(day => (
                      <div key={day}>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mt-1">{dayLabel(day)}</p>
                        {info.meals.filter(m => m.day === day).map(m => (
                          <label key={m.id} className="flex items-center gap-2 text-sm py-0.5">
                            <input type="checkbox" checked={a.meals.includes(m.id)}
                              onChange={e => setAttendee(i, {
                                ...a, meals: e.target.checked ? [...a.meals, m.id] : a.meals.filter(x => x !== m.id),
                              })} />
                            {m.label}
                          </label>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
        {type === 'single' && attendees.length < SINGLE_MAX && (
          <button type="button" onClick={addAttendee}
            className="px-4 py-2 border border-gray-300 rounded text-sm font-medium hover:bg-gray-50">
            + Add a second person
          </button>
        )}
        {type === 'group' && attendees.length < maxGroup && (
          <button type="button" onClick={addAttendee}
            className="px-4 py-2 border border-gray-300 rounded text-sm font-medium hover:bg-gray-50">
            + Add attendee ({attendees.length} of {maxGroup})
          </button>
        )}
      </Box>

      <Box title={`${type === 'group' ? 4 : 3}. Payment`}>
        <div className="space-y-2">
          {info.paymentMethods.includes('check') && (
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="pay" className="mt-1" checked={payment === 'check'} onChange={() => setPayment('check')} />
              <span><strong>Check</strong>. Mailing details are shown after you register and on your invoice.</span>
            </label>
          )}
          {info.paymentMethods.includes('wire') && (
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="pay" className="mt-1" checked={payment === 'wire'} onChange={() => setPayment('wire')} />
              <span><strong>Wire transfer</strong>. Bank details are shown after you register and on your invoice.</span>
            </label>
          )}
          {!info.paymentMethods.includes('card') && (
            <p className="text-xs text-gray-500">Credit card payment will be available soon.</p>
          )}
        </div>
        <p className="text-sm text-gray-600">Payment is due {info.paymentDueText}.</p>
      </Box>

      <Box title="Summary">
        <table className="w-full text-sm">
          <tbody>
            {attendees.map((a, i) => (
              <tr key={i} className="border-b border-gray-100">
                <td className="py-1.5">
                  {(type === 'group' && i === 0 && contactAttends
                    ? `${contact.firstName} ${contact.lastName}`
                    : `${a.firstName} ${a.lastName}`).trim() || `Attendee ${i + 1}`}
                  <span className="text-gray-500"> · {a.attendance === 'virtual' ? 'virtual' : 'in person'}</span>
                </td>
                <td className="py-1.5 text-right">{price ? formatCents(lineCents(a)) : '—'}</td>
              </tr>
            ))}
            <tr>
              <td className="pt-2 font-bold">Total</td>
              <td className="pt-2 text-right font-bold">{price ? formatCents(totalCents) : '—'}</td>
            </tr>
          </tbody>
        </table>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
          <span>
            I confirm these details are correct. I understand payment is due {info.paymentDueText}, and that
            changes and cancellations must be requested by email to registration@opportunitycrudes.com.
          </span>
        </label>
        <button type="button" onClick={submit} disabled={submitting || !price}
          className="w-full sm:w-auto px-6 py-3 bg-blue-700 text-white rounded-lg font-semibold hover:bg-blue-800 disabled:opacity-50">
          {submitting ? 'Sending…' : 'Register'}
        </button>
      </Box>
    </div>
  );
}

function PreviewNote() {
  return (
    <div className="border border-amber-300 bg-amber-50 rounded-lg p-3 text-sm text-amber-900">
      <strong>Test mode.</strong> This event is still a Draft, so only admins can see this form.
      Registrations made now are marked as tests.
    </div>
  );
}

function PaymentInstructions({ method, number, payableTo, address, wire }: {
  method: PaymentMethod; number: string; payableTo: string; address: string; wire: string;
}) {
  if (method === 'check') {
    return (
      <Box title="How to pay by check">
        <p className="text-sm text-gray-700">Make the check payable to <strong>{payableTo || '(to be confirmed)'}</strong> and write <strong>{number}</strong> on it.</p>
        {address && <p className="text-sm text-gray-700 whitespace-pre-line"><span className="font-medium">Mail to:</span>{'\n'}{address}</p>}
      </Box>
    );
  }
  if (method === 'wire') {
    return (
      <Box title="How to pay by wire transfer">
        <p className="text-sm text-gray-700">Use <strong>{number}</strong> as the payment reference.</p>
        {wire ? <p className="text-sm text-gray-700 whitespace-pre-line">{wire}</p>
          : <p className="text-sm text-gray-600">Bank details will be emailed to you.</p>}
      </Box>
    );
  }
  return null;
}
