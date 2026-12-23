'use client';
// Pieces shared by the conference forms (registration and sponsorship).

import {
  needsStateZip, type AddressInput, type PaymentMethod, type PersonInput,
} from '@/amplify/shared/registration';

export type AuthMode = 'apiKey' | 'userPool';

export function parse<T>(raw: unknown): T | null {
  let v = raw;
  for (let i = 0; i < 2 && typeof v === 'string'; i++) {
    try { v = JSON.parse(v); } catch { return null; }
  }
  return (v ?? null) as T | null;
}

export const dateLabel = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

export const inputCls = 'w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';

// ─── Small components ─────────────────────────────────────────────────────────

export function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border border-gray-200 rounded-lg p-5 bg-white space-y-4">
      <h2 className="text-lg font-bold text-gray-900">{title}</h2>
      {children}
    </section>
  );
}

export function Text({ label, value, onChange, required, type = 'text', placeholder }: {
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

export function PersonFields({ p, onChange, requireAll, address, onAddress }: {
  p: PersonInput; onChange: (p: PersonInput) => void; requireAll: boolean;
  /** Give both to also ask for the company address (the contact only). */
  address?: AddressInput; onAddress?: (a: AddressInput) => void;
}) {
  const set = (k: keyof PersonInput) => (v: string) => onChange({ ...p, [k]: v });
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <Text label="First name" value={p.firstName} onChange={set('firstName')} required />
      <Text label="Last name" value={p.lastName} onChange={set('lastName')} required />
      <Text label="Email (company address)" type="email" value={p.email} onChange={set('email')} required />
      <Text label="Company" value={p.company} onChange={set('company')} required />
      <Text label="Job title" value={p.jobTitle} onChange={set('jobTitle')} required={requireAll} />
      {address && onAddress && (
        <>
          <div className="sm:col-span-2">
            <Text label="Company address" value={address.address} required
              onChange={v => onAddress({ ...address, address: v })} />
          </div>
          <Text label="City" value={address.city} required onChange={v => onAddress({ ...address, city: v })} />
          <Text label="State / province" value={address.state} required={needsStateZip(p.country)}
            onChange={v => onAddress({ ...address, state: v })} />
          <Text label="Zip / postal code" value={address.zip} required={needsStateZip(p.country)}
            onChange={v => onAddress({ ...address, zip: v })} />
        </>
      )}
      <Text label="Country" value={p.country} onChange={set('country')} required={requireAll || !!address} />
      <Text label="Phone" type="tel" value={p.phone} onChange={set('phone')} />
    </div>
  );
}

export function PreviewNote() {
  return (
    <div className="border border-amber-300 bg-amber-50 rounded-lg p-3 text-sm text-amber-900">
      <strong>Test mode.</strong> This event is still a Draft, so only admins can see this form.
      Anything sent now is marked as a test.
    </div>
  );
}

export function PaymentInstructions({ method, number, payableTo, address, wire }: {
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

export function PaymentChoice({ methods, value, onChange, after }: {
  methods: PaymentMethod[]; value: PaymentMethod; onChange: (m: PaymentMethod) => void;
  after: string;   // "register" / "sign up"
}) {
  return (
    <div className="space-y-2">
      {methods.includes('check') && (
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="pay" className="mt-1" checked={value === 'check'} onChange={() => onChange('check')} />
          <span><strong>Check</strong>. Mailing details are shown after you {after} and on your invoice.</span>
        </label>
      )}
      {methods.includes('wire') && (
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="pay" className="mt-1" checked={value === 'wire'} onChange={() => onChange('wire')} />
          <span><strong>Wire transfer</strong>. Bank details are shown after you {after} and on your invoice.</span>
        </label>
      )}
      {!methods.includes('card') && (
        <p className="text-xs text-gray-500">Credit card payment will be available soon.</p>
      )}
    </div>
  );
}
