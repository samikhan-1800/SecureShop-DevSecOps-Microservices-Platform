'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { initials } from '@/lib/format';
import { Icon, type IconName } from './Icon';
import { useShop } from './Providers';

const links: { href: string; label: string; icon: IconName }[] = [
  { href: '/', label: 'Shop', icon: 'grid' },
  { href: '/orders', label: 'Orders', icon: 'package' },
  { href: '/architecture', label: 'Architecture', icon: 'layers' },
];

export function Logo() {
  return (
    <>
      <span className="ss-logo__mark" aria-hidden>
        <Icon name="shield-check" size={19} strokeWidth={2.2} />
      </span>
      <span className="ss-logo__word">
        SecureShop<span className="ss-logo__dot">.</span>
      </span>
    </>
  );
}

export function Header() {
  const pathname = usePathname();
  const { user, sessionLoaded, cartCount, cartBump, logout } = useShop();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={`ss-header ${scrolled ? 'ss-header--scrolled' : ''}`}>
      <div className="ss-container ss-header__bar">
        <Link href="/" className="ss-logo" aria-label="SecureShop home">
          <Logo />
        </Link>

        <nav className="ss-nav" aria-label="Main">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="ss-nav__link"
              aria-current={(l.href === '/' ? pathname === '/' : pathname.startsWith(l.href)) ? 'page' : undefined}
            >
              <Icon name={l.icon} size={17} />
              <span className="ss-nav__label">{l.label}</span>
            </Link>
          ))}
        </nav>

        <span className="ss-spacer" />

        <Link href="/cart" className="ss-nav__link ss-cart-link" data-testid="cart-link" aria-label={`Cart, ${cartCount} items`}>
          <Icon name="bag" size={18} />
          <span className="ss-nav__label">Cart</span>
          <span key={cartBump} className={`ss-count ${cartBump ? 'ss-count--bump' : ''}`} data-testid="cart-count">
            {cartCount}
          </span>
        </Link>

        {sessionLoaded &&
          (user ? (
            <div className="ss-row" style={{ gap: 10 }}>
              <Link href="/account" className="ss-account-link" title={`${user.name} · ${user.email}`} aria-label="My account" data-testid="account-link">
                <span className="ss-avatar" data-testid="user-avatar">
                  {initials(user.name)}
                </span>
                <span className="ss-account-link__text ss-hide-sm">
                  <small>Hello,</small>
                  {user.name.split(' ')[0]}
                </span>
              </Link>
              <button type="button"
                className="ss-btn ss-btn--ghost ss-btn--sm"
                onClick={() => void logout()}
                data-testid="logout"
                aria-label="Sign out"
              >
                <Icon name="logout" size={16} /> <span className="ss-hide-sm">Sign out</span>
              </button>
            </div>
          ) : (
            <Link href="/login" className="ss-btn ss-btn--primary ss-btn--sm" data-testid="login-link">
              <Icon name="user" size={16} /> <span>Sign in</span>
            </Link>
          ))}
      </div>
    </header>
  );
}
