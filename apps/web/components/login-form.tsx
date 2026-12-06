'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
type LoginConfig = { provider: 'none' | 'mock' | 'turnstile' | 'recaptcha'; siteKey: string | null };
type WidgetId = string | number;
type WidgetApi = { render: (element: HTMLElement, options: Record<string, unknown>) => WidgetId; reset: (id: WidgetId) => void; remove?: (id: WidgetId) => void; ready?: (callback: () => void) => void };
type WidgetWindow = Window & { turnstile?: WidgetApi; grecaptcha?: WidgetApi };
const widgetScripts = new Map<string, Promise<WidgetApi>>();

function loadWidget(provider: 'turnstile' | 'recaptcha'): Promise<WidgetApi> {
  const getApi = () => provider === 'turnstile' ? (window as WidgetWindow).turnstile : (window as WidgetWindow).grecaptcha;
  const existing = getApi();
  if (existing?.render) return Promise.resolve(existing);
  const cached = widgetScripts.get(provider);
  if (cached) return cached;
  const promise = new Promise<WidgetApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.async = true;
    script.src = provider === 'turnstile' ? 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit' : 'https://www.google.com/recaptcha/api.js?render=explicit';
    const timeout = setTimeout(() => { script.remove(); reject(new Error('Security challenge could not load. Reload and try again.')); }, 15000);
    script.onload = () => {
      const api = getApi();
      if (!api) { clearTimeout(timeout); reject(new Error('Security challenge is unavailable.')); return; }
      const ready = () => { clearTimeout(timeout); resolve(api); };
      if (api.ready) api.ready(ready); else ready();
    };
    script.onerror = () => { clearTimeout(timeout); script.remove(); reject(new Error('Security challenge could not load. Reload and try again.')); };
    document.head.appendChild(script);
  });
  widgetScripts.set(provider, promise);
  void promise.catch(() => widgetScripts.delete(provider));
  return promise;
}

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [config, setConfig] = useState<LoginConfig | null>(null);
  const [captchaToken, setCaptchaToken] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [passwordChangeRequired, setPasswordChangeRequired] = useState(false);
  const widgetHost = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: WidgetApi; id: WidgetId } | null>(null);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    void fetch(`${apiUrl}/api/v1/auth/login-config`, { cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Unable to load sign-in protection.');
      const result = await response.json() as LoginConfig;
      if (!['none', 'mock', 'turnstile', 'recaptcha'].includes(result.provider)) throw new Error('Unsupported sign-in protection.');
      if (active) setConfig(result);
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load sign-in protection.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!config || (config.provider !== 'turnstile' && config.provider !== 'recaptcha')) return;
    let active = true;
    const host = widgetHost.current;
    if (!config.siteKey || !host) return;
    const provider = config.provider, siteKey = config.siteKey;
    void loadWidget(provider).then(api => {
      if (!active) return;
      const id = api.render(host, { sitekey: siteKey, ...(provider === 'turnstile' ? { action: 'login' } : {}),
        callback: (token: string) => { if (active) setCaptchaToken(token); },
        'expired-callback': () => { if (active) setCaptchaToken(''); },
        'error-callback': () => { if (active) { setCaptchaToken(''); setError('Security challenge failed. Please retry.'); } },
      });
      widget.current = { api, id };
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Security challenge failed.'); });
    return () => {
      active = false;
      if (widget.current) {
        try { if (widget.current.api.remove) widget.current.api.remove(widget.current.id); else widget.current.api.reset(widget.current.id); } catch { /* Widget may already be removed. */ }
        widget.current = null;
      }
      host.replaceChildren();
    };
  }, [config]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config || lock.current) return;
    const data = new FormData(event.currentTarget);
    const token = config.provider === 'mock' ? String(data.get('testChallenge') ?? '') : captchaToken;
    if (config.provider !== 'none' && !token) { setError('Complete the security challenge before signing in.'); return; }
    lock.current = true;
    setPending(true);
    setError('');
    try {
      const response = await fetch(`${apiUrl}/api/v1/auth/login`, {
        method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: data.get('email'), password: data.get('password'), ...(mfaRequired ? { mfaCode: data.get('mfaCode') } : {}), ...(passwordChangeRequired ? { newPassword: data.get('newPassword') } : {}), ...(config.provider !== 'none' ? { captchaToken: token } : {}) }),
      });
      const result = (await response.json()) as { mfaRequired?: boolean; passwordChangeRequired?: boolean };
      if (response.status === 429) throw new Error('Too many sign-in attempts. Try again later.');
      if (response.status === 503) throw new Error('Sign-in protection is temporarily unavailable. Try again later.');
      if (!response.ok) throw new Error('Sign-in failed. Check your credentials.');
      if (result.passwordChangeRequired) {
        setPasswordChangeRequired(true); setMfaRequired(Boolean(result.mfaRequired));
        throw new Error('Choose a new password to continue.');
      }
      if (result.mfaRequired) {
        setMfaRequired(true);
        throw new Error('This account requires an authenticator code.');
      }
      router.replace('/dashboard');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign-in failed.');
    } finally {
      setCaptchaToken('');
      try { if (widget.current) widget.current.api.reset(widget.current.id); } catch { /* Require a new token. */ }
      setPending(false);
      lock.current = false;
    }
  }

  const requiresWidget = config?.provider === 'turnstile' || config?.provider === 'recaptcha';
  return (
    <form className="space-y-5" onSubmit={submit}>
      <label className="block text-sm font-medium">Email
        <input className="mt-2 w-full rounded-xl border border-[var(--line)] px-4 py-3 outline-none focus:border-[var(--accent)]" name="email" type="email" autoComplete="username" required maxLength={254} />
      </label>
      <label className="block text-sm font-medium">Password
        <input className="mt-2 w-full rounded-xl border border-[var(--line)] px-4 py-3 outline-none focus:border-[var(--accent)]" name="password" type="password" autoComplete="current-password" required maxLength={128} />
      </label>
      {requiresWidget && <div ref={widgetHost} aria-label="Security challenge" />}
      {config?.provider === 'mock' && <label className="block text-sm font-medium">Test challenge (non-production only)<input className="input" name="testChallenge" type="password" required /></label>}
      {passwordChangeRequired && <label className="block text-sm font-medium">New password (12+ characters)<input className="input" name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>}
      {mfaRequired && <label className="block text-sm font-medium">Authenticator or recovery code<input className="input" name="mfaCode" autoComplete="one-time-code" required maxLength={32} /></label>}
      {!config && !error && <p className="muted text-sm">Loading sign-in protection…</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <button className="w-full rounded-xl bg-[var(--accent)] px-4 py-3 font-semibold text-white disabled:opacity-60" disabled={pending || !config || (requiresWidget && !captchaToken)} type="submit">{pending ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
