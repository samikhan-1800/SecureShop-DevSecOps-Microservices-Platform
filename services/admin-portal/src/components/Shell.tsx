'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { Spinner, ToastProvider } from './ui';
import { api, SESSION_EXPIRED_EVENT } from '@/lib/api';
import type { AdminUser } from '@/lib/types';

const NAV: { href: string; label: string; icon: IconName }[] = [
  { href: '/', label: 'Dashboard', icon: 'gauge' },
  { href: '/orders', label: 'Orders', icon: 'receipt' },
  { href: '/products', label: 'Products', icon: 'package' },
  { href: '/users', label: 'Customers', icon: 'users' },
  { href: '/email', label: 'E-mail & alerts', icon: 'mail' },
  { href: '/system', label: 'System health', icon: 'activity' },
];

interface Session {
  admin: AdminUser;
  storefrontUrl: string | null;
  version: string;
}
const SessionCtx = createContext<Session | null>(null);
export const useSession = () => useContext(SessionCtx);

function initials(name: string, email: string) {
  const src = name.trim() || email;
  return src
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [open, setOpen] = useState(false);
  const isLogin = pathname === '/login';

  const loadSession = useCallback(async () => {
    try {
      const admin = await api.me();
      const cfg = await api.config().catch(() => ({ storefrontUrl: null, version: 'unknown' }));
      setSession({ admin, storefrontUrl: cfg.storefrontUrl, version: cfg.version });
    } catch {
      setSession(null);
      if (!isLogin) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    } finally {
      setChecking(false);
    }
  }, [isLogin, pathname, router]);

  useEffect(() => {
    if (isLogin) {
      setChecking(false);
      return;
    }
    if (!session) void loadSession();
  }, [isLogin, session, loadSession]);

  useEffect(() => {
    // A full navigation resets every page's state; no stale admin data survives.
    const expired = () => window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}&expired=1`);
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  if (isLogin) return <ToastProvider>{children}</ToastProvider>;

  if (checking || !session) {
    return (
      <div className="state" style={{ minHeight: '100vh', alignContent: 'center' }} aria-busy="true">
        <Spinner size={26} />
        <p>Checking your admin session…</p>
      </div>
    );
  }

  const logout = async () => {
    await api.logout().catch(() => undefined);
    setSession(null);
    router.replace('/login');
  };
  const current = NAV.find((n) => (n.href === '/' ? pathname === '/' : pathname.startsWith(n.href)));

  return (
    <SessionCtx.Provider value={session}>
      <ToastProvider>
        <div className="shell">
          <aside className={`side${open ? ' is-open' : ''}`} aria-label="Admin navigation">
            <div className="side__brand">
              <span className="side__logo">
                <Icon name="shield-check" size={20} />
              </span>
              <div>
                <div className="side__name">SecureShop</div>
                <div className="side__tag">Admin console</div>
              </div>
            </div>
            <div className="side__label">Manage</div>
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="side__link" aria-current={current?.href === n.href ? 'page' : undefined}>
                <Icon name={n.icon} size={18} />
                {n.label}
              </Link>
            ))}
            {session.storefrontUrl && (
              <a className="side__link" href={session.storefrontUrl} target="_blank" rel="noreferrer">
                <Icon name="external" size={18} />
                Open storefront
              </a>
            )}
            <div className="side__foot">
              <div className="side__node">
                <strong>Dedicated admin node</strong>
                Own EC2 instance · own Elastic IP · build {session.version.slice(0, 7)}
              </div>
              <div className="side__user">
                <span className="avatar">{initials(session.admin.name, session.admin.email)}</span>
                <div className="side__who">
                  <b>{session.admin.name || 'Administrator'}</b>
                  <span>{session.admin.email}</span>
                </div>
                <button type="button" className="side__logout" onClick={logout} aria-label="Sign out" title="Sign out" data-testid="admin-logout">
                  <Icon name="logout" size={16} />
                </button>
              </div>
            </div>
          </aside>
          <div className="main">
            <header className="topbar">
              <button type="button" className="btn btn--ghost btn--icon btn--sm topbar__menu" onClick={() => setOpen((o) => !o)} aria-label="Menu">
                <Icon name="menu" size={16} />
              </button>
              <div className="topbar__crumbs">
                <span>Admin</span>
                <Icon name="chevron-right" size={14} />
                <b>{current?.label ?? 'Details'}</b>
              </div>
              <div className="topbar__spacer" />
              <span className="badge badge--ok">Signed in as admin</span>
            </header>
            <main className="content" id="main">
              {children}
            </main>
          </div>
        </div>
      </ToastProvider>
    </SessionCtx.Provider>
  );
}
