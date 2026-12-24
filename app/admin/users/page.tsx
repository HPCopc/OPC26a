'use client';

import { useEffect, useMemo, useState } from 'react';
import { fetchAuthSession } from 'aws-amplify/auth';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '@/amplify/data/resource';
import { downloadCsv } from '@/lib/csv';

const client = generateClient<Schema>({ authMode: 'userPool' });

type Profile = Schema['UserProfile']['type'];

type CognitoUser = {
  Username:   string;
  Enabled:    boolean;
  UserStatus: string;
  UserCreateDate?: string;
  Attributes: { Name: string; Value: string }[];
};

function attr(user: CognitoUser, name: string) {
  return user.Attributes?.find(a => a.Name === name)?.Value ?? '';
}

/** One line of the list: the sign-in account plus its profile, if it has one. */
type Row = {
  user:    CognitoUser;
  profile: Profile | undefined;
  email:   string;
  first:   string;
  last:    string;
  company: string;
};

function toRow(user: CognitoUser, profiles: Map<string, Profile>): Row {
  const profile = profiles.get(attr(user, 'sub'));
  return {
    user, profile,
    email:   attr(user, 'email'),
    first:   profile?.givenName   || attr(user, 'given_name'),
    last:    profile?.familyName  || attr(user, 'family_name'),
    company: profile?.companyName || attr(user, 'custom:companyName'),
  };
}

const fullName = (r: Row) => [r.first, r.last].filter(Boolean).join(' ');

type SortKey = 'name' | 'company' | 'email' | 'status';
const SORT_TEXT: Record<SortKey, (r: Row) => string> = {
  name:    r => [r.last, r.first].filter(Boolean).join(' '),
  company: r => r.company,
  email:   r => r.email,
  status:  r => statusLabel(r.user),
};

function formatDay(iso: string | undefined): string {
  return iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}

/** The profile's conferences JSON, {"conf27":"registered"}, in words. */
function conferenceLines(json: string | null | undefined): string[] {
  try {
    return Object.entries(JSON.parse(json || '{}') as Record<string, string>)
      .map(([id, state]) => `${id.replace(/^conf(\d\d)$/, 'Conference 20$1')}: ${state}`);
  } catch {
    return [];
  }
}

// Cognito's account states, in plain words.
const STATUS: Record<string, { label: string; hint: string; tone: string }> = {
  CONFIRMED:            { label: 'Confirmed', hint: 'Has signed in and set a password.', tone: 'bg-green-100 text-green-700' },
  FORCE_CHANGE_PASSWORD: { label: 'Invited, not signed in yet',
    hint: 'Created by a registration or an invite; has not used the temporary password. Use "Resend invitation" if it was lost or expired (7 days).',
    tone: 'bg-amber-100 text-amber-800' },
  UNCONFIRMED:          { label: 'Sign-up not confirmed',
    hint: 'Signed up but never entered the email code. They can sign in with their email and password to get a new code ("Resend code").',
    tone: 'bg-amber-100 text-amber-800' },
  RESET_REQUIRED:       { label: 'Password reset required', hint: 'They need to use "Forgot password" on the sign-in page.', tone: 'bg-amber-100 text-amber-800' },
};

const statusLabel = (u: CognitoUser) => STATUS[u.UserStatus]?.label ?? u.UserStatus;

const BASE = process.env.NEXT_PUBLIC_API_URL;

// The admin API requires the signed-in user's Cognito access token
async function apiFetch(init: RequestInit = {}) {
  const session = await fetchAuthSession();
  const token = session.tokens?.accessToken?.toString();
  if (!token) throw new Error('You are not signed in.');

  const res = await fetch(`${BASE}/admin/users`, {
    ...init,
    headers: { ...init.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error('You do not have permission to manage users.');
    throw new Error(data?.error ?? `Request failed (${res.status}).`);
  }
  return data;
}

async function loadProfiles(): Promise<Map<string, Profile>> {
  const byId = new Map<string, Profile>();
  let nextToken: string | null | undefined;
  do {
    const res: Awaited<ReturnType<typeof client.models.UserProfile.list>> =
      await client.models.UserProfile.list({ limit: 1000, nextToken });
    if (res.errors?.length) throw new Error(res.errors[0].message);
    for (const p of res.data) byId.set(p.userId, p);
    nextToken = res.nextToken;
  } while (nextToken);
  return byId;
}

function StatusBadges({ user }: { user: CognitoUser }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span
        title={STATUS[user.UserStatus]?.hint ?? user.UserStatus}
        className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS[user.UserStatus]?.tone ?? 'bg-slate-100 text-slate-600'}`}
      >
        {statusLabel(user)}
      </span>
      {!user.Enabled && (
        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-600">Disabled</span>
      )}
    </span>
  );
}

function ProfilePanel({ row, onClose, actions }: { row: Row; onClose: () => void; actions: React.ReactNode }) {
  const { profile: p, user } = row;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const cityLine = [p?.city, [p?.state, p?.zipCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const sections: [string, [string, string][]][] = [
    ['Contact', [
      ['Name', fullName(row)], ['Email', row.email], ['Phone', p?.phoneNumber || attr(user, 'phone_number')],
    ]],
    ['Work', [['Company', row.company], ['Job title', p?.jobTitle ?? '']]],
    ['Address', [['Street', p?.addressLine1 ?? ''], ['City', cityLine], ['Country', p?.country ?? '']]],
    ['Account', [
      ['Status', `${statusLabel(user)}${user.Enabled ? '' : ' (disabled)'}`],
      ['Signed up', formatDay(user.UserCreateDate)],
      ['Subscription', p?.subscriptionType ?? ''],
      ['Profile', p?.profileCompleted ? 'Complete' : 'Not completed'],
    ]],
    ['Conferences', conferenceLines(p?.conferences).map(line => line.split(': ') as [string, string])],
  ];

  return (
    <aside aria-label="User profile"
      className="fixed inset-y-0 right-0 z-40 w-full max-w-sm bg-white border-l border-slate-200 shadow-xl overflow-y-auto p-6">
      <div className="flex items-start justify-between gap-4 mb-4">
        <h2 className="text-lg font-bold text-slate-800 wrap-anywhere">{fullName(row) || row.email}</h2>
        <button onClick={onClose} aria-label="Close profile"
          className="px-2 py-1 text-sm rounded border border-slate-200 text-slate-600 hover:bg-slate-50">✕</button>
      </div>

      {!p && (
        <p className="mb-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
          No profile details were found for this account.
        </p>
      )}

      {sections.map(([title, fields]) => (
        <section key={title} className="mb-5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">{title}</h3>
          {fields.length === 0 ? <p className="text-sm text-slate-400">None</p> : (
            <dl className="grid grid-cols-[6.5rem_1fr] gap-y-1 text-sm">
              {fields.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="text-slate-800 wrap-anywhere">{value || '—'}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}

      <div className="border-t border-slate-200 pt-4 flex flex-wrap gap-2">{actions}</div>
    </aside>
  );
}

export default function UsersPage() {
  const [users, setUsers]           = useState<CognitoUser[]>([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [email, setEmail]           = useState('');
  const [tempPw, setTempPw]         = useState('');
  const [busy, setBusy]             = useState(false);
  const [notice, setNotice]         = useState<string | null>(null);
  const [profiles, setProfiles]     = useState<Map<string, Profile>>(new Map());
  const [profileError, setProfileError] = useState(false);
  const [search, setSearch]         = useState('');
  const [status, setStatus]         = useState('all');
  const [enabled, setEnabled]       = useState('all');
  const [sort, setSort]             = useState<{ key: SortKey; down: boolean }>({ key: 'name', down: false });
  const [openId, setOpenId]         = useState<string | null>(null);   // Username of the open profile

  async function load() {
    setLoading(true);
    // The list still works without profiles, just with fewer details.
    const profilesLoading = loadProfiles()
      .then(map => { setProfiles(map); setProfileError(false); })
      .catch(err => { console.error('[UsersPage] Profiles failed:', err); setProfileError(true); });
    try {
      const data = await apiFetch();
      await profilesLoading;
      setUsers(Array.isArray(data) ? data : []);
      setError(Array.isArray(data) ? null : 'API error — check configuration.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to API.');
    }
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function call(body: object, done?: string) {
    setBusy(true);
    setNotice(null);
    try {
      await apiFetch({ method: 'POST', body: JSON.stringify(body) });
      await load();
      if (done) setNotice(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleInvite() {
    if (!email || !tempPw) return;
    await call({ action: 'create', email, tempPassword: tempPw });
    setEmail(''); setTempPw(''); setShowInvite(false);
  }

  const rows = useMemo(() => users.map(u => toRow(u, profiles)), [users, profiles]);

  const shown = useMemo(() => {
    // Every word must appear somewhere: "smith valero" is Smith at Valero.
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const text = SORT_TEXT[sort.key];
    return rows
      .filter(r => {
        if (status !== 'all' && r.user.UserStatus !== status) return false;
        if (enabled !== 'all' && r.user.Enabled !== (enabled === 'enabled')) return false;
        const haystack = `${r.first} ${r.last} ${r.company} ${r.email}`.toLowerCase();
        return words.every(w => haystack.includes(w));
      })
      .sort((a, b) => {
        const x = text(a), y = text(b);
        if (!x || !y) return x ? -1 : y ? 1 : 0;   // blanks last, either direction
        return x.localeCompare(y, undefined, { sensitivity: 'base' }) * (sort.down ? -1 : 1);
      });
  }, [rows, search, status, enabled, sort]);

  const openRow = rows.find(r => r.user.Username === openId);

  function exportCsv() {
    downloadCsv(`users-${new Date().toLocaleDateString('en-CA')}.csv`, [
      ['First name', 'Last name', 'Email', 'Company', 'Job title', 'Phone', 'Address', 'City', 'State', 'Zip', 'Country',
        'Status', 'Enabled', 'Signed up', 'Subscription', 'Conferences'],
      ...shown.map(r => [
        r.first, r.last, r.email, r.company, r.profile?.jobTitle ?? '',
        r.profile?.phoneNumber || attr(r.user, 'phone_number'),
        r.profile?.addressLine1 ?? '', r.profile?.city ?? '', r.profile?.state ?? '', r.profile?.zipCode ?? '', r.profile?.country ?? '',
        statusLabel(r.user), r.user.Enabled ? 'Yes' : 'No', formatDay(r.user.UserCreateDate),
        r.profile?.subscriptionType ?? '', conferenceLines(r.profile?.conferences).join('; '),
      ]),
    ]);
  }

  /** The buttons for one account, in its row and in its profile panel. */
  const actionsFor = (user: CognitoUser) => (
    <>
      {user.UserStatus === 'FORCE_CHANGE_PASSWORD' && (
        <button
          disabled={busy}
          title="Email a new invitation with a new temporary password"
          onClick={() => {
            const e = attr(user, 'email');
            if (confirm(`Send ${e} a new invitation with a new temporary password?`)) {
              call({ action: 'resend-invite', username: user.Username }, `A new invitation was sent to ${e}.`);
            }
          }}
          className="px-3 py-1 text-xs rounded border border-amber-300 hover:bg-amber-50 text-amber-800 disabled:opacity-50"
        >
          Resend invitation
        </button>
      )}
      <button
        disabled={busy}
        onClick={() => call({ action: user.Enabled ? 'disable' : 'enable', username: user.Username })}
        className="px-3 py-1 text-xs rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-50"
      >
        {user.Enabled ? 'Disable' : 'Enable'}
      </button>
      <button
        disabled={busy}
        onClick={() => { if (confirm(`Delete ${attr(user, 'email')}?`)) call({ action: 'delete', username: user.Username }); }}
        className="px-3 py-1 text-xs rounded border border-red-200 hover:bg-red-50 text-red-600 disabled:opacity-50"
      >
        Delete
      </button>
    </>
  );

  const selectClass = 'border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white';

  return (
    <div className="p-8 max-w-6xl mx-auto">

      {error && (
        <p className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded px-4 py-2">
          {error}
        </p>
      )}

      {notice && (
        <p className="mb-4 text-sm text-green-700 bg-green-50 border border-green-200 rounded px-4 py-2">
          {notice}
        </p>
      )}

      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-800">User Management</h1>
        <button
          onClick={() => setShowInvite(true)}
          className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold rounded transition-colors"
        >
          + Invite User
        </button>
      </div>

      {/* Invite modal */}
      {showInvite && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-sm">
            <h2 className="text-lg font-semibold mb-4">Invite User</h2>
            <div className="flex flex-col gap-3">
              <input
                type="email" placeholder="Email address" value={email}
                onChange={e => setEmail(e.target.value)}
                className="border border-slate-200 rounded px-3 py-2 text-sm"
              />
              <input
                type="text" placeholder="Temporary password" value={tempPw}
                onChange={e => setTempPw(e.target.value)}
                className="border border-slate-200 rounded px-3 py-2 text-sm"
              />
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={handleInvite} disabled={busy}
                className="flex-1 py-2 bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold rounded disabled:opacity-50">
                Send Invite
              </button>
              <button onClick={() => setShowInvite(false)}
                className="flex-1 py-2 border border-slate-200 text-sm rounded text-slate-600 hover:bg-slate-50">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {profileError && (
        <p className="mb-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-4 py-2">
          Some names and companies couldn&apos;t be loaded. Refresh the page to try again.
        </p>
      )}

      {/* Search and filters */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input type="search" value={search} onChange={e => setSearch(e.target.value)}
          aria-label="Search users" placeholder="Search name, company, email or domain"
          className="flex-1 min-w-60 border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white" />
        <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className={selectClass}>
          <option value="all">All statuses</option>
          {Object.entries(STATUS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select aria-label="Enabled or disabled" value={enabled} onChange={e => setEnabled(e.target.value)} className={selectClass}>
          <option value="all">Enabled and disabled</option>
          <option value="enabled">Enabled only</option>
          <option value="disabled">Disabled only</option>
        </select>
        <button onClick={exportCsv} disabled={loading || shown.length === 0}
          className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50">
          Export list (CSV)
        </button>
      </div>
      {!loading && (
        <p role="status" className="mb-3 text-xs text-slate-500">
          Showing {shown.length} of {rows.length} users. Click a user to see their profile.
        </p>
      )}

      {/* Table */}
      {loading && users.length === 0 ? (
        <p className="text-sm text-slate-400">Loading users…</p>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                {(['name', 'company', 'email', 'status'] as SortKey[]).map(key => (
                  <th key={key} aria-sort={sort.key === key ? (sort.down ? 'descending' : 'ascending') : undefined}
                    className="text-left px-4 py-3 font-semibold text-slate-600">
                    <button className="capitalize hover:text-slate-900"
                      onClick={() => setSort({ key, down: sort.key === key && !sort.down })}>
                      {key} <span aria-hidden="true">{sort.key === key ? (sort.down ? '↓' : '↑') : ''}</span>
                    </button>
                  </th>
                ))}
                <th className="text-right px-4 py-3 font-semibold text-slate-600">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-400">
                    {rows.length === 0 ? 'No users found.' : 'No users match your search.'}
                  </td>
                </tr>
              ) : (
                shown.map(r => (
                  <tr key={r.user.Username} onClick={() => setOpenId(r.user.Username)}
                    className={`cursor-pointer ${r.user.Username === openId ? 'bg-amber-50' : 'hover:bg-slate-50'}`}>
                    <td className="px-4 py-3">
                      <button className="text-left font-medium text-amber-700 hover:underline"
                        aria-label={`Open the profile of ${fullName(r) || r.email}`}>
                        {fullName(r) || '—'}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-slate-800">{r.company || '—'}</td>
                    <td className="px-4 py-3 text-slate-800 wrap-anywhere">{r.email || '—'}</td>
                    <td className="px-4 py-3"><StatusBadges user={r.user} /></td>
                    <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                      <div className="flex justify-end gap-2 whitespace-nowrap">{actionsFor(r.user)}</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {openRow && (
        <ProfilePanel row={openRow} onClose={() => setOpenId(null)} actions={actionsFor(openRow.user)} />
      )}
    </div>
  );
}
