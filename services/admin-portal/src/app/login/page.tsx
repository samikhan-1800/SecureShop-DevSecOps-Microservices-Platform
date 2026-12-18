'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from '@/components/Icon';
import { Alert, Button, codeOf } from '@/components/ui';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/format';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [next, setNext] = useState('/');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get('next');
    if (target && target.startsWith('/') && !target.startsWith('//') && target !== '/login') setNext(target);
    if (params.get('expired')) setNotice('Your session expired. Please sign in again.');
    // Already signed in? Skip the form.
    api.me().then(() => router.replace(target && target.startsWith('/') && !target.startsWith('//') ? target : '/'), () => undefined);
  }, [router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(email.trim(), password);
      router.replace(next);
    } catch (err) {
      setError(errorMessage(codeOf(err)));
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <section className="login__art">
        <div className="side__brand" style={{ padding: 0 }}>
          <span className="side__logo">
            <Icon name="shield-check" size={20} />
          </span>
          <div>
            <div className="side__name">SecureShop</div>
            <div className="side__tag">Admin console</div>
          </div>
        </div>
        <div>
          <h1>Run the store from one secure back office.</h1>
          <p>Orders, fulfilment e-mails, catalogue, pricing and customers, served from a dedicated admin node with its own address.</p>
        </div>
        <div className="login__facts">
          {[
            ['receipt', 'Fulfil orders: customers are e-mailed on every status change'],
            ['tag', 'Publish products, stock levels and discounts to the shop instantly'],
            ['lock', 'Admin role checked on every request, every action audit-logged'],
          ].map(([icon, text]) => (
            <div className="login__fact" key={text}>
              <span>
                <Icon name={icon as 'receipt'} size={17} />
              </span>
              {text}
            </div>
          ))}
        </div>
      </section>
      <section className="login__panel">
        <form className="login__form" onSubmit={submit} noValidate>
          <div>
            <h2>Admin sign in</h2>
            <p className="muted" style={{ marginTop: 4 }}>
              Only accounts with the admin role can sign in here.
            </p>
          </div>
          {notice && !error && <Alert tone="info">{notice}</Alert>}
          {error && (
            <div data-testid="admin-login-error">
              <Alert tone="bad">{error}</Alert>
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="submit" busy={busy} disabled={!email || !password} data-testid="admin-login-submit" icon="lock">
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </section>
    </div>
  );
}
