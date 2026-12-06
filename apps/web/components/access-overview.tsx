'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useControlPanel } from './app-shell';
import { PageHeading } from './page-heading';
import { apiRequest } from '../lib/api';

type Staff = { id: string; email: string; displayName: string; active: boolean; mfaEnabled: boolean; passwordChangeRequired: boolean; roles: { role: { code: string } }[] };
type Action = 'create' | 'active' | 'delete' | 'reset' | 'password' | 'start' | 'confirm' | 'disable';
type Result = { temporaryPassword?: string; secret?: string; account?: string; issuer?: string; recoveryCodes?: string[]; reauthenticate?: boolean };

export function AccessOverview() {
  const router = useRouter();
  const { user } = useControlPanel();
  const admin = user.roles.includes('ADMIN');
  const [staff, setStaff] = useState<Staff[]>([]);
  const [action, setAction] = useState<Action | null>(null);
  const [target, setTarget] = useState<Staff | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    if (!admin) return;
    let active = true;
    void apiRequest<Staff[]>('/staff').then(rows => { if (active) setStaff(rows); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load staff.'); });
    return () => { active = false; };
  }, [admin]);

  const self = staff.find(row => row.id === user.id);
  function open(next: Action, row: Staff | null = null) {
    if (lock.current || result?.temporaryPassword || result?.recoveryCodes || result?.reauthenticate) return;
    setAction(next); setTarget(row); setError(''); setNotice('');
    if (next !== 'confirm') setResult(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || lock.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const body: Record<string, string | boolean> = { currentPassword: String(data.get('currentPassword') ?? '') };
    const mfaCode = String(data.get('mfaCode') ?? '').trim();
    if (mfaCode) body.mfaCode = mfaCode;
    let path = '/staff';
    if (action === 'create') {
      body.email = String(data.get('email') ?? '');
      body.displayName = String(data.get('displayName') ?? '');
    } else if (action === 'active' && target) {
      path += '/' + target.id + '/active'; body.active = !target.active;
    } else if (action === 'delete' && target) {
      path += '/' + target.id;
    } else if (action === 'reset' && target) {
      path += '/' + target.id + '/reset';
    } else if (action === 'password') {
      path += '/self/password'; body.newPassword = String(data.get('newPassword') ?? '');
      if (body.newPassword !== data.get('confirmPassword')) { setError('New passwords do not match.'); return; }
    } else if (action === 'start') path += '/self/mfa/start';
    else if (action === 'confirm') {
      path += '/self/mfa/confirm'; body.enrollmentCode = String(data.get('enrollmentCode') ?? '').trim();
    } else if (action === 'disable') path += '/self/mfa/disable';
    else return;
    lock.current = true; setPending(true); setError(''); setNotice('');
    try {
      const response = await apiRequest<Result>(path, { method: action === 'delete' ? 'DELETE' : 'POST', body: JSON.stringify(body) });
      form.reset(); setResult(response); setAction(null); setTarget(null); setNotice(action === 'delete' ? 'Account deleted.' : 'Saved successfully.');
      if (!response.reauthenticate && !response.secret) {
        try { setStaff(await apiRequest<Staff[]>('/staff')); } catch { setNotice('Saved successfully. Reload the page to refresh the staff list.'); }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save.');
    } finally { lock.current = false; setPending(false); }
  }

  async function signInAgain() {
    try { await apiRequest('/auth/logout', { method: 'POST' }); } catch { /* Server already revoked sessions. */ }
    setResult(null);
    router.replace('/login');
    router.refresh();
  }

  const protectedResult = Boolean(result?.temporaryPassword || result?.recoveryCodes || result?.reauthenticate);
  const disabled = pending || protectedResult;
  const actionLabel: Record<Action, string> = { create: 'Create ADMIN account', active: target?.active ? 'Disable account' : 'Activate account',
    delete: 'Delete account', reset: 'Reset password and authenticator', password: 'Change password', start: 'Set up authenticator', confirm: 'Confirm authenticator', disable: 'Disable authenticator' };
  return (
    <>
      <PageHeading title="Users / Roles" description="Individual staff accounts, administrator access and account security. No public registration." />
      <section className="panel">
        <h3 className="font-semibold">Current operator</h3>
        <p className="mt-2 text-sm">{user.displayName} · {user.email}</p>
        <p className="muted mt-1 text-sm">{user.roles.join(', ')}</p>
        {admin && self && <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn" disabled={disabled} onClick={() => open('password')}>Change password</button>
          <button className="btn" disabled={disabled} onClick={() => open(self.mfaEnabled ? 'disable' : 'start')}>{self.mfaEnabled ? 'Disable authenticator' : 'Set up authenticator'}</button>
          <span className="text-sm">MFA: {self.mfaEnabled ? 'Enabled' : 'Not enabled'}</span>
        </div>}
      </section>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
      {admin && <section className="panel mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Staff accounts</h3><button className="btn" disabled={disabled} onClick={() => open('create')}>Add administrator</button></div>
        <div className="table-wrap mt-3"><table>
          <thead><tr><th>Name / email</th><th>Role</th><th>Account</th><th>MFA</th><th>Actions</th></tr></thead>
          <tbody>{staff.map(row => <tr key={row.id}>
            <td>{row.displayName}<div className="muted text-xs">{row.email}</div></td>
            <td>{row.roles.map(r => r.role.code).join(', ')}</td><td>{row.active ? 'Active' : 'Disabled'}{row.passwordChangeRequired && <div className="text-xs">Password change required</div>}</td>
            <td>{row.mfaEnabled ? 'Enabled' : 'Off'}</td>
            <td>{row.id === user.id ? 'Current operator' : <div className="flex flex-wrap gap-2"><button className="btn" disabled={disabled} onClick={() => open('active', row)}>{row.active ? 'Disable' : 'Activate'}</button><button className="btn" disabled={disabled} onClick={() => open('reset', row)}>Reset access</button><button className="button-small danger" type="button" disabled={disabled} onClick={() => open('delete', row)}>Delete</button></div>}</td>
          </tr>)}</tbody>
        </table></div>
      </section>}
      {action && <form key={action + (target?.id ?? '')} onSubmit={submit} className="panel mt-6 space-y-3">
        <h3 className="font-semibold">{actionLabel[action]}{target ? ' — ' + target.email : ''}</h3>
        {action === 'create' && <><label className="block">Name<input className="input" name="displayName" required maxLength={100} /></label><label className="block">Email<input className="input" name="email" type="email" required maxLength={254} /></label></>}
        {action === 'reset' && <p className="text-sm">This revokes existing sessions, clears the target’s authenticator and issues a new temporary password. Verify their identity before sharing it securely.</p>}
        {action === 'delete' && <p className="text-sm">Permanently remove this account and its sign-in access. Previous activity remains attributed to this account in the audit history.</p>}
        {action === 'active' && <p className="text-sm">Changing account access revokes all current sessions.</p>}
        {action === 'password' && <><label className="block">New password<input className="input" type="password" name="newPassword" required minLength={12} maxLength={128} autoComplete="new-password" /></label><label className="block">Confirm password<input className="input" type="password" name="confirmPassword" required minLength={12} maxLength={128} autoComplete="new-password" /></label></>}
        {action === 'confirm' && <label className="block">Six-digit code from the new authenticator<input className="input" name="enrollmentCode" required pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" /></label>}
        <label className="block">Your current password<input className="input" type="password" name="currentPassword" required maxLength={128} autoComplete="current-password" /></label>
        {self?.mfaEnabled && <label className="block">Your authenticator or recovery code<input className="input" name="mfaCode" required maxLength={32} autoComplete="one-time-code" /></label>}
        <div className="flex gap-2"><button className="btn" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Confirm'}</button><button className="btn" type="button" disabled={pending} onClick={() => { setAction(null); setError(''); }}>Cancel</button></div>
      </form>}
      {result?.secret && <section className="panel mt-6"><h3 className="font-semibold">Authenticator setup</h3><p className="text-sm">In your authenticator, add a time-based account named {result.issuer} — {result.account}. Enter this setup key manually, then confirm within 10 minutes.</p><code className="block break-all my-3">{result.secret}</code><button className="btn" disabled={pending || action === 'confirm'} onClick={() => open('confirm')}>Enter confirmation code</button></section>}
      {result?.temporaryPassword && <section className="panel mt-6"><h3 className="font-semibold">One-time temporary password</h3><p className="text-sm">Share securely with the intended staff member. They must change it on their first sign-in. It will not be shown again.</p><code className="block break-all my-3">{result.temporaryPassword}</code><button className="btn" onClick={() => setResult(null)}>I have saved it</button></section>}
      {result?.recoveryCodes && <section className="panel mt-6"><h3 className="font-semibold">One-time recovery codes</h3><p className="text-sm">Store privately. Each code works once. These codes will not be shown again.</p><pre className="whitespace-pre-wrap my-3">{result.recoveryCodes.join('\n')}</pre></section>}
      {result?.reauthenticate && <section className="panel mt-6"><p className="text-sm">Your sessions were revoked. Save any recovery codes above before continuing.</p><button className="btn" onClick={() => void signInAgain()}>Sign in again</button></section>}
    </>
  );
}
