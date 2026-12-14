'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/format';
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
    <div className="ss-auth ss-card ss-card--pad">
      <span className="ss-eyebrow">{isLogin ? 'Welcome back' : 'Join SecureShop'}</span>
      <h1 className="ss-h1">{isLogin ? 'Sign in' : 'Create your account'}</h1>
      <form className="ss-stack" onSubmit={submit} style={{ marginTop: 16 }}>
        {!isLogin && (
          <label className="ss-field">
            <span className="ss-label">Name</span>
            <input className="ss-input" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} data-testid="auth-name" />
          </label>
        )}
        <label className="ss-field">
          <span className="ss-label">E-mail</span>
          <input
            className="ss-input"
            type="email"
            required
            autoComplete="email"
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
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            data-testid="auth-password"
          />
          {!isLogin && <span className="ss-muted" style={{ fontSize: 13 }}>At least 8 characters.</span>}
        </label>
        {error && (
          <div className="ss-alert" role="alert" data-testid="auth-error">
            {errorMessage(error)}
          </div>
        )}
        <button className="ss-btn ss-btn--accent ss-btn--block" disabled={busy} data-testid="auth-submit">
          {busy ? 'Please wait…' : isLogin ? 'Sign in' : 'Create account'}
        </button>
      </form>
      <p className="ss-muted" style={{ marginTop: 16 }}>
        {isLogin ? (
          <>
            New here? <Link href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link>
          </>
        ) : (
          <>
            Already have an account? <Link href={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link>
          </>
        )}
      </p>
    </div>
  );
}
