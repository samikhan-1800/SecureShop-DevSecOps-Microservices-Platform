'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/format';
import { Icon } from './Icon';
import { Lottie } from './Lottie';
import { useShop } from './Providers';

/** Only same-site relative paths are allowed as post-login redirects (no open redirect). */
function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { setUser, refreshCart } = useShop();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = mode === 'login' ? await api.login(email, password) : await api.signup(name, email, password);
      setUser(user);
      await refreshCart();
      window.location.assign(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'request_failed');
      setBusy(false);
    }
  }

  const isLogin = mode === 'login';
  return (
    <div className="ss-auth ss-card">
      <div className="ss-auth__form">
        <span className="ss-eyebrow">{isLogin ? 'Welcome back' : 'Join SecureShop'}</span>
        <h1 className="ss-h1">{isLogin ? 'Sign in to your account' : 'Create your account'}</h1>
        <p className="ss-muted" style={{ margin: '0 0 12px' }}>
          {isLogin ? 'Pick up where you left off. Your cart is waiting.' : 'It takes a few seconds, and your password is stored as a bcrypt hash.'}
        </p>
        <form className="ss-stack" onSubmit={submit}>
          {!isLogin && (
            <label className="ss-field">
              <span className="ss-label">Full name</span>
              <input
                className="ss-input"
                required
                autoComplete="name"
                placeholder="Ada Lovelace"
                value={name}
                onChange={(e) => setName(e.target.value)}
                data-testid="auth-name"
              />
            </label>
          )}
          <label className="ss-field">
            <span className="ss-label">E-mail</span>
            <input
              className="ss-input"
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              data-testid="auth-email"
            />
          </label>
          <label className="ss-field">
            <span className="ss-label">Password</span>
            <input
              className="ss-input"
              type="password"
              required
              minLength={isLogin ? 1 : 8}
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              placeholder={isLogin ? 'Your password' : 'At least 8 characters'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="auth-password"
            />
            {!isLogin && <span className="ss-field__hint">Use 8 or more characters.</span>}
          </label>
          {error && (
            <div className="ss-alert" role="alert" data-testid="auth-error">
              <Icon name="x" size={18} /> {errorMessage(error)}
            </div>
          )}
          <button type="submit" className="ss-btn ss-btn--primary ss-btn--lg ss-btn--block" disabled={busy} data-testid="auth-submit">
            {busy ? (
              <>
                <Icon name="loader" size={17} className="ss-spin" /> Please wait…
              </>
            ) : isLogin ? (
              <>
                Sign in <Icon name="arrow-right" size={17} />
              </>
            ) : (
              <>
                Create account <Icon name="arrow-right" size={17} />
              </>
            )}
          </button>
        </form>
        <p className="ss-muted" style={{ marginTop: 18, fontSize: 14.5 }}>
          {isLogin ? (
            <>
              New to SecureShop?{' '}
              <Link className="ss-link" href={`/signup?next=${encodeURIComponent(next)}`}>
                Create an account
              </Link>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <Link className="ss-link" href={`/login?next=${encodeURIComponent(next)}`}>
                Sign in
              </Link>
            </>
          )}
        </p>
      </div>
      <aside className="ss-auth__aside">
        <Lottie name="shield" className="ss-auth__anim" />
        <h2 className="ss-h2">Your session is protected end to end.</h2>
        <ul className="ss-checklist">
          <li>
            <Icon name="check" size={16} strokeWidth={2.6} /> Signed JWT in an httpOnly, SameSite=Strict cookie that page
            scripts can&apos;t read.
          </li>
          <li>
            <Icon name="check" size={16} strokeWidth={2.6} /> Sign-in attempts are rate-limited at the API gateway.
          </li>
          <li>
            <Icon name="check" size={16} strokeWidth={2.6} /> Passwords are hashed with bcrypt and never logged.
          </li>
        </ul>
      </aside>
    </div>
  );
}
