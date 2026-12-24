'use client';
// Ads shown above the footer (components/SponsorSection.tsx). The address
// says "sponsors" because ad blockers can block one containing "ads".
import { useEffect, useState } from 'react';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '@/amplify/data/resource';
import ImageUploadField from '@/components/admin/ImageUploadField';
import SponsorCard from '@/components/SponsorCard';
import { isImageSrc, safeHref } from '@/lib/links';
import { useMessage } from '@/lib/utils';

const client = generateClient<Schema>({ authMode: 'userPool' });

type AdRecord = Schema['SiteAd']['type'];

const emptyForm = {
  name: '', imageUrl: '', headline: '', text: '', buttonLabel: '', href: '',
  newTab: true, isActive: true, startDate: '', endDate: '',
};
type AdForm = typeof emptyForm;

function toForm(r: AdRecord): AdForm {
  return {
    name:        r.name,
    imageUrl:    r.imageUrl ?? '',
    headline:    r.headline ?? '',
    text:        r.text ?? '',
    buttonLabel: r.buttonLabel ?? '',
    href:        r.href ?? '',
    newTab:      !!r.newTab,
    isActive:    !!r.isActive,
    startDate:   r.startDate ?? '',
    endDate:     r.endDate ?? '',
  };
}

function toInput(f: AdForm) {
  const orNull = (s: string) => s.trim() || null;
  return {
    name:        f.name.trim(),
    imageUrl:    orNull(f.imageUrl),
    headline:    orNull(f.headline),
    text:        orNull(f.text),
    buttonLabel: orNull(f.buttonLabel),
    href:        orNull(f.href),
    newTab:      f.newTab,
    isActive:    f.isActive,
    startDate:   orNull(f.startDate),
    endDate:     orNull(f.endDate),
  };
}

function problemWith(f: AdForm): string | null {
  if (!f.name.trim()) return 'Enter the advertiser name.';
  if (!f.imageUrl.trim() && !f.headline.trim() && !f.text.trim()) return 'Add an image, a headline or some text.';
  if (f.imageUrl.trim() && !isImageSrc(f.imageUrl.trim())) return 'The image must be uploaded here or be an https:// address.';
  if (f.href.trim() && !safeHref(f.href)) return 'The link must be a site path like /contact or start with https://';
  if (f.buttonLabel.trim() && !f.href.trim()) return 'The button needs a link.';
  if (f.startDate && f.endDate && f.endDate < f.startDate) return 'The end date is before the start date.';
  return null;
}

/** Same rule as the publishedSiteAds resolver: US Eastern dates, inclusive. */
function statusOf(ad: AdRecord): { label: string; className: string } {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  if (!ad.isActive) return { label: 'Off', className: 'bg-slate-200 text-slate-700' };
  if (ad.endDate && ad.endDate < today) return { label: 'Ended', className: 'bg-red-100 text-red-700' };
  if (ad.startDate && ad.startDate > today) return { label: 'Scheduled', className: 'bg-blue-100 text-blue-700' };
  return { label: 'Showing', className: 'bg-emerald-100 text-emerald-700' };
}

const inputClass = 'w-full border rounded-lg px-3 py-2 text-sm';

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-medium mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

export default function AdminAdsPage() {
  const [ads, setAds]         = useState<AdRecord[]>([]);
  const [loaded, setLoaded]   = useState(false);
  const [busy, setBusy]       = useState(false);
  const [form, setForm]       = useState<AdForm | null>(null);   // null = list
  const [editingId, setEditingId] = useState<string | null>(null);
  const { message, showMessage } = useMessage();

  async function load() {
    const all: AdRecord[] = [];
    let nextToken: string | null | undefined;
    do {
      const res: Awaited<ReturnType<typeof client.models.SiteAd.list>> =
        await client.models.SiteAd.list({ limit: 1000, nextToken });
      if (res.errors?.length) throw new Error(res.errors[0].message);
      all.push(...res.data);
      nextToken = res.nextToken;
    } while (nextToken);
    setAds(all.sort((a, b) => a.sortOrder - b.sortOrder));
  }

  useEffect(() => {
    load()
      .then(() => setLoaded(true))
      .catch(err => showMessage(`❌ Failed to load ads: ${(err as Error).message}`));
  }, []);

  /** Runs a change, reloads the list and reports how it went. */
  async function run(action: () => Promise<void>, done: string): Promise<boolean> {
    setBusy(true);
    try {
      await action();
      await load();
      showMessage(`✅ ${done}`);
      return true;
    } catch (err) {
      showMessage(`❌ ${(err as Error).message}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function check({ errors }: { errors?: { message: string }[] }) {
    if (errors?.length) throw new Error(errors[0].message);
  }

  async function save() {
    if (!form) return;
    const problem = problemWith(form);
    if (problem) { showMessage(`❌ ${problem}`); return; }
    const input = toInput(form);
    const ok = await run(async () => {
      check(editingId
        ? await client.models.SiteAd.update({ id: editingId, ...input })
        : await client.models.SiteAd.create({ ...input, sortOrder: Math.max(0, ...ads.map(a => a.sortOrder)) + 10 }));
    }, 'Saved');
    if (ok) setForm(null);
  }

  function remove(ad: AdRecord) {
    if (!confirm(`Delete the ad "${ad.name}"? This can't be undone.`)) return;
    run(async () => check(await client.models.SiteAd.delete({ id: ad.id })), 'Deleted');
  }

  function toggle(ad: AdRecord) {
    run(async () => check(await client.models.SiteAd.update({ id: ad.id, isActive: !ad.isActive })),
      ad.isActive ? 'Turned off' : 'Turned on');
  }

  function move(i: number, dir: -1 | 1) {
    const next = [...ads];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    run(async () => {
      const results = await Promise.all(next.map((ad, k) =>
        ad.sortOrder === (k + 1) * 10 ? null : client.models.SiteAd.update({ id: ad.id, sortOrder: (k + 1) * 10 })));
      results.forEach(r => r && check(r));
    }, 'Order saved');
  }

  function open(ad: AdRecord | null) {
    setEditingId(ad?.id ?? null);
    setForm(ad ? toForm(ad) : emptyForm);
  }

  const banner = message && (
    <div role="status" className="px-4 py-2 rounded-lg bg-slate-100 text-sm text-center">{message}</div>
  );

  if (form) {
    const set = (patch: Partial<AdForm>) => setForm({ ...form, ...patch });
    return (
      <div className="p-6 space-y-5 max-w-3xl">
        <h1 className="text-xl font-bold text-slate-800">{editingId ? 'Edit Ad' : 'New Ad'}</h1>
        {banner}

        <div className="border rounded-xl bg-white p-5 space-y-4">
          <Field label="Advertiser name *" hint="Not shown on the ad, but read aloud to visitors who can't see the picture.">
            <input className={inputClass} value={form.name} onChange={e => set({ name: e.target.value })} />
          </Field>

          <div>
            <p className="text-sm font-medium mb-1">Image</p>
            <ImageUploadField value={form.imageUrl} onChange={imageUrl => set({ imageUrl })}
              position="center" onPositionChange={() => {}} showPosition={false} />
            <p className="text-xs text-slate-400 mt-1">
              Best size: 1200 × 628 pixels, the same for every ad. Avoid &quot;ad&quot; or &quot;banner&quot; in
              the file name: some visitors&apos; ad blockers hide those.
            </p>
          </div>

          <Field label="Headline" hint="Optional.">
            <input className={inputClass} value={form.headline} onChange={e => set({ headline: e.target.value })} />
          </Field>
          <Field label="Text" hint="Optional. One or two short sentences.">
            <textarea rows={3} className={inputClass} value={form.text} onChange={e => set({ text: e.target.value })} />
          </Field>
          <Field label="Link" hint="Where a click goes: https://… or a page on this site like /conference.">
            <input className={inputClass} value={form.href} placeholder="https://"
              onChange={e => set({ href: e.target.value })} />
          </Field>
          <Field label="Button label" hint="Optional, e.g. Learn more. The whole ad is clickable either way.">
            <input className={inputClass} value={form.buttonLabel} onChange={e => set({ buttonLabel: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.newTab} onChange={e => set({ newTab: e.target.checked })} />
            Open the link in a new tab
          </label>
        </div>

        <div className="border rounded-xl bg-white p-5 space-y-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isActive} onChange={e => set({ isActive: e.target.checked })} />
            On
          </label>
          <div className="grid grid-cols-2 gap-4">
            <Field label="First day" hint="Optional. Empty = right away.">
              <input type="date" className={inputClass} value={form.startDate} onChange={e => set({ startDate: e.target.value })} />
            </Field>
            <Field label="Last day" hint="Optional. Shows through this day, US Eastern time.">
              <input type="date" className={inputClass} value={form.endDate} onChange={e => set({ endDate: e.target.value })} />
            </Field>
          </div>
        </div>

        <div>
          <p className="text-sm font-medium mb-2">Preview</p>
          <div className="w-full max-w-sm">
            <SponsorCard item={{ id: 'preview', ...form, newTab: true }} />
          </div>
        </div>

        <div className="flex gap-3">
          <button onClick={save} disabled={busy}
            className="px-5 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700 disabled:opacity-50">
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button onClick={() => setForm(null)} disabled={busy} className="px-5 py-2 border rounded-lg text-sm hover:bg-slate-50">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-5 max-w-5xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Ads</h1>
          <p className="text-sm text-slate-500">
            Shown above the footer, three per row, in this order. Not shown on the sign-in, profile, and
            conference registration and sponsorship pages.
          </p>
        </div>
        <button onClick={() => open(null)} disabled={!loaded}
          className="px-4 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap">
          + New ad
        </button>
      </div>
      {banner}

      {loaded && ads.length === 0 && (
        <p className="border border-dashed rounded-xl p-6 text-center text-sm text-slate-600 bg-white">
          No ads yet. The section stays hidden until you add one.
        </p>
      )}

      {ads.map((ad, i) => {
        const status = statusOf(ad);
        return (
          <div key={ad.id} className="border rounded-xl bg-white shadow-sm p-4 flex flex-wrap items-center gap-4">
            <div className="w-32 aspect-[1200/628] bg-slate-100 rounded border overflow-hidden shrink-0">
              {isImageSrc(ad.imageUrl) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={ad.imageUrl!} alt="" className="w-full h-full object-contain" />
              )}
            </div>
            <div className="flex-1 min-w-48 text-sm">
              <p className="font-semibold text-slate-800">
                {ad.name}{' '}
                <span className={`text-xs font-semibold px-2 py-0.5 rounded ${status.className}`}>{status.label}</span>
              </p>
              {ad.href && <p className="text-xs text-slate-500 break-all">{ad.href}</p>}
              {(ad.startDate || ad.endDate) && (
                <p className="text-xs text-slate-500">{ad.startDate || 'now'} to {ad.endDate || 'no end date'}</p>
              )}
            </div>
            <div className="flex gap-1 text-xs">
              <button disabled={i === 0 || busy} onClick={() => move(i, -1)} aria-label={`Move ${ad.name} up`}
                className="px-2 py-1 border rounded disabled:opacity-30">↑</button>
              <button disabled={i === ads.length - 1 || busy} onClick={() => move(i, 1)} aria-label={`Move ${ad.name} down`}
                className="px-2 py-1 border rounded disabled:opacity-30">↓</button>
              <button disabled={busy} onClick={() => toggle(ad)} className="px-2 py-1 border rounded">
                {ad.isActive ? 'Turn off' : 'Turn on'}
              </button>
              <button disabled={busy} onClick={() => open(ad)} className="px-2 py-1 border rounded text-amber-700">Edit</button>
              <button disabled={busy} onClick={() => remove(ad)} className="px-2 py-1 border rounded text-red-600">Delete</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
