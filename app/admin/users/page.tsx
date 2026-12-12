'use client';

import { useEffect, useState } from 'react';
import { fetchAuthSession } from 'aws-amplify/auth';

type CognitoUser = {
  Username:   string;
  Enabled:    boolean;
  UserStatus: string;
  Attributes: { Name: string; Value: string }[];
};

function attr(user: CognitoUser, name: string) {
  return user.Attributes?.find(a => a.Name === name)?.Value ?? '—';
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

export default function UsersPage() {
  const [users, setUsers]           = useState<CognitoUser[]>([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [email, setEmail]           = useState('');
  const [tempPw, setTempPw]         = useState('');
  const [busy, setBusy]             = useState(false);
  const [notice, setNotice]         = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const data = await apiFetch();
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

  return (
    <div className="p-8 max-w-5xl mx-auto">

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

      {/* Table */}
      {loading ? (
        <p className="text-sm text-slate-400">Loading users…</p>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Email</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Status</th>
                <th className="text-left px-4 py-3 font-semibold text-slate-600">Enabled</th>
                <th className="text-right px-4 py-3 font-semibold text-slate-600">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-400">
                    No users found.
                  </td>
                </tr>
              ) : (
                users.map(user => (
                  <tr key={user.Username} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-800">{attr(user, 'email')}</td>
                    <td className="px-4 py-3">
                      <span
                        title={STATUS[user.UserStatus]?.hint ?? user.UserStatus}
                        className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS[user.UserStatus]?.tone ?? 'bg-slate-100 text-slate-600'}`}
                      >
                        {STATUS[user.UserStatus]?.label ?? user.UserStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${user.Enabled ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                        {user.Enabled ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right flex justify-end gap-2">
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
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}