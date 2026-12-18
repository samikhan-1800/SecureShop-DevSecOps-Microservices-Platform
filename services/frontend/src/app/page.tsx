'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { Icon, type IconName } from '@/components/Icon';
import { Lottie } from '@/components/Lottie';
import { ProductCard } from '@/components/ProductCard';
import { api } from '@/lib/api';
import { pluralize } from '@/lib/format';
import type { PlatformHealth, Product } from '@/lib/types';

const FEATURES: { icon: IconName; tone: string; title: string; body: string }[] = [
  {
    icon: 'shield-check',
    tone: '',
    title: 'Secure by default',
    body: 'Sessions live in httpOnly, SameSite=Strict cookies. The gateway verifies every JWT, rate-limits sign-ins and strips spoofed identity headers.',
  },
  {
    icon: 'scan',
    tone: 'ss-icon-tile--teal',
    title: 'Scanned on every push',
    body: 'SonarQube quality gates and Trivy image scans block a release before it reaches the cluster. Secrets never touch the build log.',
  },
  {
    icon: 'refresh',
    tone: 'ss-icon-tile--amber',
    title: 'Self-healing releases',
    body: 'Zero-downtime rolling deploys, two replicas per service spread across nodes, and an automatic rollback when the end-to-end tests fail.',
  },
];

export default function CatalogPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState<string>('');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [error, setError] = useState(false);
  const [health, setHealth] = useState<PlatformHealth | null>(null);

  useEffect(() => {
    api
      .categories()
      .then((c) => setCategories(c.map((x) => x.name)))
      .catch(() => setCategories([]));
    api
      .health()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setProducts(null);
    api
      .products({ q: debounced, category })
      .then((items) => {
        if (!cancelled) {
          setProducts(items);
          setError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProducts([]);
          setError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, category]);

  const skeletons = useMemo(() => Array.from({ length: 6 }, (_, i) => <div key={i} className="ss-skeleton" />), []);
  const servicesUp = health ? Object.values(health.services).filter((s) => s.status === 'up').length : null;
  const servicesTotal = health ? Object.keys(health.services).length : null;

  return (
    <>
      <section className="ss-hero">
        <div className="ss-hero__copy">
          <span className="ss-pill">
            <b>{health?.status === 'ok' ? 'Live' : 'Status'}</b>
            {health
              ? `${servicesUp}/${servicesTotal} services healthy${health.version ? ` · build ${health.version.slice(0, 7)}` : ''}`
              : 'Running on self-managed Kubernetes'}
          </span>
          <h1 className="ss-display">
            Well-made gear, <span className="ss-gradient-text">shipped securely.</span>
          </h1>
          <p className="ss-lead">
            A curated store for audio, wearables and workspace essentials. Each page is served by eight microservices on
            Kubernetes, and every release is tested, scanned and deployed by an automated DevSecOps pipeline.
          </p>
          <div className="ss-hero__cta">
            <a href="#catalogue" className="ss-btn ss-btn--primary ss-btn--lg">
              Shop the collection <Icon name="arrow-right" size={17} />
            </a>
            <Link href="/architecture" className="ss-btn ss-btn--lg">
              <Icon name="layers" size={17} /> See how it&apos;s built
            </Link>
          </div>
          <p className="ss-subtle" style={{ margin: 0, fontSize: 13.5 }}>
            Demo checkout: pay with <span className="ss-kbd">4242 4242 4242 4242</span>, any future expiry and any CVC.
            <br />
            Use <span className="ss-kbd">4000 0000 0000 0002</span> to see a declined payment.
          </p>
        </div>

        <div className="ss-hero__art">
          <Lottie name="hero" label="Animated diagram: a secure core coordinating six microservices" />
          <div className="ss-hero__float ss-hero__float--a">
            <span className="ss-hero__icon ss-hero__icon--teal">
              <Icon name="scan" size={18} />
            </span>
            <div>
              <strong>Image scan passed</strong>
              <small>Trivy · 0 high / critical CVEs</small>
            </div>
          </div>
          <div className="ss-hero__float ss-hero__float--b">
            <span className="ss-hero__icon ss-hero__icon--indigo">
              <Icon name="rocket" size={18} />
            </span>
            <div>
              <strong>Rolling deploy complete</strong>
              <small>0 downtime · auto-rollback armed</small>
            </div>
          </div>
        </div>
      </section>

      <section className="ss-trust" aria-label="Platform at a glance">
        <div>
          <strong>8</strong>
          <span>independent microservices</span>
        </div>
        <div>
          <strong>12</strong>
          <span>automated pipeline stages</span>
        </div>
        <div>
          <strong>2×</strong>
          <span>replicas per service, spread across nodes</span>
        </div>
        <div>
          <strong>100%</strong>
          <span>of images scanned before deploy</span>
        </div>
      </section>

      <section id="catalogue" className="ss-section" style={{ scrollMarginTop: 90 }}>
        <div className="ss-section__head">
          <div>
            <span className="ss-eyebrow">The collection</span>
            <h2 className="ss-h2" style={{ marginTop: 10 }}>
              Things worth keeping
            </h2>
          </div>
          <label className="ss-search">
            <Icon name="search" size={18} />
            <input
              className="ss-input"
              type="search"
              placeholder="Search headphones, lamps, bottles…"
              aria-label="Search products"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="search"
            />
          </label>
        </div>

        <div className="ss-toolbar">
          <div className="ss-chips" role="group" aria-label="Filter by category">
            {['', ...categories].map((c) => (
              <button type="button" key={c || 'all'} className="ss-chip" aria-pressed={category === c} onClick={() => setCategory(c)}>
                {c || 'All products'}
              </button>
            ))}
          </div>
          {products && products.length > 0 && <span className="ss-subtle">{pluralize(products.length, 'product')}</span>}
        </div>

        {error && (
          <div className="ss-alert" style={{ marginBottom: 18 }}>
            <Icon name="activity" size={18} /> The catalogue is temporarily unavailable. Please refresh in a moment.
          </div>
        )}

        {products === null ? (
          <div className="ss-grid">{skeletons}</div>
        ) : products.length === 0 && !error ? (
          <EmptyState title="Nothing matches that search" testId="catalog-empty">
            <p className="ss-muted" style={{ margin: 0 }}>
              Try another word, or clear the category filter.
            </p>
            <button type="button"
              className="ss-btn"
              onClick={() => {
                setQuery('');
                setCategory('');
              }}
            >
              Clear filters
            </button>
          </EmptyState>
        ) : (
          <div className="ss-grid" data-testid="product-grid">
            {products.map((p, i) => (
              <ProductCard key={p.id} product={p} index={i} />
            ))}
          </div>
        )}
      </section>

      <section className="ss-section">
        <div className="ss-section__head">
          <div>
            <span className="ss-eyebrow">Built differently</span>
            <h2 className="ss-h2" style={{ marginTop: 10 }}>
              Production-grade engineering behind a simple store
            </h2>
          </div>
        </div>
        <div className="ss-features">
          {FEATURES.map((f) => (
            <article key={f.title} className="ss-card ss-card--hover ss-feature">
              <span className={`ss-icon-tile ${f.tone}`}>
                <Icon name={f.icon} size={22} />
              </span>
              <h3 className="ss-h3">{f.title}</h3>
              <p>{f.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ss-section">
        <div className="ss-cta-band">
          <div>
            <span className="ss-eyebrow" style={{ color: 'var(--secondary-300)' }}>
              Under the hood
            </span>
            <h2 className="ss-h2" style={{ marginTop: 10 }}>
              Watch a commit travel from Git to production.
            </h2>
            <p>
              Follow a commit through the 12-stage pipeline, trace a request across the microservices and check live health
              for every service in the cluster.
            </p>
            <div className="ss-row">
              <Link href="/architecture#pipeline" className="ss-btn ss-btn--primary ss-btn--lg">
                Explore the architecture <Icon name="arrow-right" size={17} />
              </Link>
              <Link href="/architecture#services" className="ss-btn ss-btn--dark ss-btn--lg">
                <Icon name="activity" size={17} /> Live service health
              </Link>
            </div>
          </div>
          <Lottie name="rocket" className="ss-cta-band__anim" />
        </div>
      </section>
    </>
  );
}
