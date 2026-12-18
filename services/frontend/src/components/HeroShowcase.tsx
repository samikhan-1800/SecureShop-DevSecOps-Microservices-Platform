'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { formatPrice, pricing } from '@/lib/format';
import { productImage } from '@/lib/productImages';
import type { Product } from '@/lib/types';
import { Icon } from './Icon';

interface Shot {
  key: string;
  href: string;
  name: string;
  category: string;
  image: string;
  price?: string;
  was?: string;
  discount?: number;
}

/** Shown before the catalogue loads (and if it cannot load). */
const FALLBACK: Shot[] = [
  { key: 'aud-hal-01', name: 'Halcyon ANC Headphones', category: 'Audio' },
  { key: 'wea-orb-01', name: 'Orbit Smartwatch', category: 'Wearables' },
  { key: 'wrk-key-01', name: 'Keystone Mechanical Keyboard', category: 'Workspace' },
  { key: 'hom-hrt-01', name: 'Hearth Pour-Over Kit', category: 'Home' },
  { key: 'out-can-01', name: 'Canopy Ultralight Tent', category: 'Outdoor' },
  { key: 'aud-peb-01', name: 'Pebble Bluetooth Speaker', category: 'Audio' },
].map((s) => ({ ...s, href: '#catalogue', image: productImage({ sku: s.key }) ?? '' }));

const INTERVAL = 3800;

/**
 * Hero "orbit" showcase: the featured product cross-fades with a slow zoom
 * while the rest of the catalogue orbits around it. Click any orbiting item
 * to feature it. Pauses on hover/focus; static under prefers-reduced-motion.
 */
export function HeroShowcase({ products }: { products: Product[] | null }) {
  const shots = useMemo<Shot[]>(() => {
    const live = (products ?? [])
      .filter((p) => pricing(p).available)
      .map((p): Shot | null => {
        const image = productImage(p);
        const pr = pricing(p);
        return image
          ? {
              key: p.id,
              href: `/products/${p.id}`,
              name: p.name,
              category: p.category,
              image,
              price: formatPrice(pr.final),
              was: pr.onSale ? formatPrice(pr.original) : undefined,
              discount: pr.onSale ? pr.discount : undefined,
            }
          : null;
      })
      .filter((s): s is Shot => s !== null)
      .sort((a, b) => (b.discount ?? 0) - (a.discount ?? 0))
      .slice(0, 6);
    return live.length >= 3 ? live : FALLBACK;
  }, [products]);

  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const current = shots[active % shots.length];

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setActive((i) => (i + 1) % shots.length), INTERVAL);
    return () => clearInterval(t);
  }, [paused, shots.length]);

  return (
    <div
      className={`ss-orbit${paused ? ' is-paused' : ''}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="ss-orbit__glow" aria-hidden />
      <div className="ss-orbit__ring ss-orbit__ring--outer" aria-hidden />
      <div className="ss-orbit__ring ss-orbit__ring--inner" aria-hidden />

      <div className="ss-orbit__stage">
        {shots.map((s, i) => (
          <img
            key={s.key}
            src={s.image}
            alt={i === active % shots.length ? s.name : ''}
            width={1200}
            height={900}
            className={`ss-orbit__photo${i === active % shots.length ? ' is-active' : ''}`}
            loading={i < 2 ? 'eager' : 'lazy'}
            decoding="async"
          />
        ))}
        <div className="ss-orbit__shine" aria-hidden />
      </div>

      <div className="ss-orbit__track" aria-hidden={false}>
        {shots.map((s, i) => {
          const angle = (360 / shots.length) * i;
          return (
            <button
              key={s.key}
              type="button"
              className={`ss-orbit__sat${i === active % shots.length ? ' is-active' : ''}`}
              style={{ '--a': `${angle}deg` } as React.CSSProperties}
              onClick={() => setActive(i)}
              aria-label={`Show ${s.name}`}
            >
              <span className="ss-orbit__sat-inner">
                <img src={s.image} alt="" width={1200} height={900} loading="lazy" decoding="async" />
              </span>
            </button>
          );
        })}
      </div>

      <Link href={current.href} className="ss-orbit__card" key={current.key}>
        <span className="ss-orbit__cat">{current.category}</span>
        <strong>{current.name}</strong>
        {current.price && (
          <span className="ss-orbit__price">
            {current.price}
            {current.was && <s>{current.was}</s>}
            {current.discount && <em>-{current.discount}%</em>}
          </span>
        )}
        <span className="ss-orbit__go">
          <Icon name="arrow-right" size={16} />
        </span>
      </Link>

      <div className="ss-orbit__chip ss-orbit__chip--scan">
        <span className="ss-orbit__chip-icon">
          <Icon name="shield-check" size={16} />
        </span>
        <span>
          <strong>Image scan passed</strong>
          <small>Trivy · 0 critical CVEs</small>
        </span>
      </div>
      <div className="ss-orbit__chip ss-orbit__chip--deploy">
        <span className="ss-orbit__chip-icon ss-orbit__chip-icon--accent">
          <Icon name="rocket" size={16} />
        </span>
        <span>
          <strong>Deployed in 0s downtime</strong>
          <small>Rolling update · auto-rollback</small>
        </span>
      </div>

      <div className="ss-orbit__progress" aria-hidden>
        {shots.map((s, i) => (
          <span key={s.key} className={i === active % shots.length ? 'is-active' : i < active % shots.length ? 'is-done' : ''} />
        ))}
      </div>
    </div>
  );
}
