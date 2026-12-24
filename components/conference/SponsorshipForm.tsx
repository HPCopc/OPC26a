'use client';
// Sponsorship sign-up (/conference/sponsorships). Levels and prices come from
// Admin → Events; the server (conferenceRegister function) sets the amount.
// The sponsor gets a confirmation email; the office sends the invoice.

import { useEffect, useRef, useState } from 'react';
import { generateClient } from 'aws-amplify/data';
import { fetchAuthSession } from 'aws-amplify/auth';
import type { Schema } from '@/amplify/data/resource';
import { formatCents } from '@/amplify/shared/conferenceEvent';
import {
  emptyAddress, emptyPerson, sponsorProblems,
  type ContactInput, type PaymentMethod, type RegistrationInfo, type RegistrationResult, type SponsorInput,
} from '@/amplify/shared/registration';
import { useUserProfile } from '@/lib/useUserProfile';
import {
  Box, PersonFields, PaymentChoice, PaymentInstructions, PreviewNote,
  dateLabel, parse, type AuthMode,
} from './formParts';

const client = generateClient<Schema>();

export default function SponsorshipForm({ eventId }: { eventId?: string }) {
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [info, setInfo] = useState<RegistrationInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [levelId, setLevelId] = useState('');
  const [contact, setContact] = useState<ContactInput>({ ...emptyPerson(), ...emptyAddress() });
  const [payment, setPayment] = useState<PaymentMethod>('check');

  const [problems, setProblems] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<Extract<RegistrationResult, { ok: true }> | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const { status: profileStatus, profile } = useUserProfile();

  // Signed-in users (and admins, for draft events) use their login.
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
        if (i.available) setPayment(i.paymentMethods[0] ?? 'check');
      })
      .catch(e => setLoadError((e as Error).message));
  }, [authMode, eventId]);

  // Prefill from a signed-in member's profile.
  useEffect(() => {
    if (profileStatus !== 'ready' || !profile) return;
    setContact(c => (c.email ? c : {
      firstName: profile.givenName ?? '', lastName: profile.familyName ?? '',
      email: profile.email ?? '', company: profile.companyName ?? '',
      jobTitle: profile.jobTitle ?? '', country: profile.country ?? '', phone: profile.phoneNumber ?? '',
      address: profile.addressLine1 ?? '', city: profile.city ?? '',
      state: profile.state ?? '', zip: profile.zipCode ?? '',
    }));
  }, [profileStatus, profile]);

  if (loadError) {
    return <p className="text-red-700">The sponsorship form could not be loaded: {loadError}. Please refresh the page.</p>;
  }
  // Full height: on a page that is briefly short, Next skips scrolling to the
  // top, and the browser returns to the old depth once the form appears.
  if (!info) return <p className="min-h-screen text-gray-500">Loading sponsorship form…</p>;
  if (!info.available || !info.sponsorLevels?.length) {
    return (
      <div className="border border-gray-200 rounded-lg p-8 text-center bg-slate-50">
        <p className="text-lg font-semibold text-gray-800">Online sponsorship sign-up is not open at the moment.</p>
        <p className="text-sm text-gray-600 mt-2">Interested in sponsoring? Email registration@opportunitycrudes.com.</p>
      </div>
    );
  }
  const { sponsorLevels, sponsorDueText } = info;
  const openEventId = info.eventId;

  // The form sits below the page's text, so scroll to it, not the page top.
  const toTop = () => setTimeout(() => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);

  async function submit() {
    const input: SponsorInput = { eventId: openEventId, type: 'sponsor', levelId, contact, paymentMethod: payment };
    const p = sponsorProblems(input, sponsorLevels);
    setProblems(p);
    if (p.length) { toTop(); return; }
    setSubmitting(true);
    try {
      const { data, errors } = await client.mutations.submitConferenceRegistration(
        { input: JSON.stringify(input) }, { authMode: authMode ?? 'apiKey' });
      if (errors?.length) throw new Error(errors[0].message);
      const r = parse<RegistrationResult>(data);
      if (!r) throw new Error('No response');
      if (r.ok) setResult(r); else setProblems([r.error]);
    } catch (e) {
      setProblems([`Your sign-up could not be sent (${(e as Error).message}). Please try again.`]);
    } finally {
      setSubmitting(false);
      toTop();
    }
  }

  return (
    <div ref={top} className="space-y-5 scroll-mt-4">
      {result ? (
        <>
          {result.preview && <PreviewNote />}
          <div className="border border-green-200 bg-green-50 rounded-lg p-6">
            <p className="text-sm font-semibold text-green-800 uppercase tracking-wide">Sponsorship received</p>
            <p className="text-2xl font-bold text-gray-900 mt-1">{result.number}</p>
            <p className="text-gray-700 mt-2">
              {result.sponsorLevel} · <strong>{formatCents(result.totalCents)}</strong>, due by{' '}
              <strong>{dateLabel(result.dueDate)}</strong>.
            </p>
            <p className="text-sm text-gray-600 mt-2">
              Thank you. A confirmation will be emailed to you, and an invoice will be sent separately.
              Please quote <strong>{result.number}</strong> with your payment and in any email to us.
            </p>
          </div>
          <PaymentInstructions method={result.paymentMethod} number={result.number}
            payableTo={result.checkPayableTo} address={result.checkMailingAddress} wire={result.wireInstructions} />
        </>
      ) : (
        <>
          <h2 className="text-2xl font-bold text-gray-900">Sponsorship Sign-Up</h2>
          {info.preview && <PreviewNote />}

          {problems.length > 0 && (
            <div role="alert" className="border border-red-200 bg-red-50 rounded-lg p-4 text-sm text-red-800">
              <p className="font-semibold mb-1">Please check the following:</p>
              <ul className="list-disc pl-5 space-y-0.5">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
            </div>
          )}

          <Box title="1. Sponsorship type">
            <div className="grid sm:grid-cols-2 gap-3">
              {sponsorLevels.map(l => (
                <button key={l.id} type="button" aria-pressed={levelId === l.id} onClick={() => setLevelId(l.id)}
                  className={`text-left border rounded-lg p-4 transition-colors ${levelId === l.id
                    ? 'border-blue-700 ring-2 ring-blue-200 bg-blue-50' : 'border-gray-300 hover:border-gray-400 bg-white'}`}>
                  <span className="block font-semibold text-gray-900">{l.name}</span>
                  <span className="block text-sm font-semibold text-blue-800 mt-1">{formatCents(l.cents).replace(/\.00$/, '')}</span>
                </button>
              ))}
            </div>
          </Box>

          <Box title="2. Contact">
            <PersonFields p={contact} onChange={p => setContact({ ...contact, ...p })} requireAll
              address={contact} onAddress={a => setContact({ ...contact, ...a })} />
          </Box>

          <Box title="3. Payment">
            <PaymentChoice methods={info.paymentMethods} value={payment} onChange={setPayment} after="sign up" />
            <p className="text-sm text-gray-600">Payment is due {sponsorDueText}.</p>
          </Box>

          <button type="button" onClick={submit} disabled={submitting}
            className="w-full sm:w-auto px-6 py-3 bg-blue-700 text-white rounded-lg font-semibold hover:bg-blue-800 disabled:opacity-50">
            {submitting ? 'Sending…' : 'Submit'}
          </button>
        </>
      )}
    </div>
  );
}
