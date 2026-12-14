'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { initials } from '@/lib/format';
import { useShop } from './Providers';

const links = [
  { href: '/', label: 'Shop' },
  { href: '/orders', label: 'Orders' },
  { href: '/architecture', label: 'Architecture' },
];

export function Header() {
  const pathname = usePathname();
  const { user, sessionLoaded, cartCount, cartBump, logout } = useShop();

  return (
    <header className="ss-header">
      <div className="ss-container ss-header__bar">
        <Link href="/" className="ss-logo" aria-label="SecureShop home">
          <span className="ss-logo__mark" aria-hidden>
            S<span>.</span>
          </span>
          SecureShop
        </Link>

        <nav className="ss-nav" aria-label="Main">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="ss-nav__link"
              aria-current={(l.href === '/' ? pathname === '/' : pathname.startsWith(l.href)) ? 'page' : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <span className="ss-spacer" />

        <Link href="/cart" className="ss-nav__link ss-cart-link" data-testid="cart-link">
          Cart
          <span key={cartBump} className={`ss-count ${cartBump ? 'ss-count--bump' : ''}`} data-testid="cart-count">
            {cartCount}
          </span>
        </Link>

        {sessionLoaded &&
          (user ? (
            <div className="ss-row">
              <span className="ss-avatar" title={user.email} data-testid="user-avatar">
                {initials(user.name)}
              </span>
              <button className="ss-link-btn ss-hide-sm" onClick={() => void logout()} data-testid="logout">
                Sign out
              </button>
            </div>
          ) : (
            <Link href="/login" className="ss-btn ss-btn--sm" data-testid="login-link">
              Sign in
            </Link>
          ))}
      </div>
    </header>
  );
}
