'use client';

import { useEffect, useMemo, useState } from 'react';
import { ProductCard } from '@/components/ProductCard';
import { EmptyState } from '@/components/EmptyState';
import { api } from '@/lib/api';
import type { Product } from '@/lib/types';

export default function CatalogPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState<string>('');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .categories()
      .then((c) => setCategories(c.map((x) => x.name)))
      .catch(() => setCategories([]));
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

  return (
    <>
      <section className="ss-hero">
        <div>
          <span className="ss-eyebrow">Thoughtful gear, shipped securely</span>
          <h1 className="ss-display">Things worth keeping.</h1>
          <p className="ss-lead">
            A small catalogue of well-made goods. Every page you see was built, scanned and deployed by an automated
            DevSecOps pipeline.
          </p>
        </div>
        <aside className="ss-hero__panel">
          <span className="ss-eyebrow" style={{ color: '#ffb4a3' }}>
            Demo checkout
          </span>
          <strong>Pay with 4242 4242 4242 4242</strong>
          <span style={{ opacity: 0.75 }}>Any future expiry and any CVC. Use 4000 0000 0000 0002 to see a decline.</span>
        </aside>
      </section>

      <div className="ss-toolbar">
        <label className="ss-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            className="ss-input"
            type="search"
            placeholder="Search the catalogue"
            aria-label="Search products"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="search"
          />
        </label>
        <div className="ss-chips" role="group" aria-label="Filter by category">
          {['', ...categories].map((c) => (
            <button key={c || 'all'} className="ss-chip" aria-pressed={category === c} onClick={() => setCategory(c)}>
              {c || 'All'}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="ss-alert">The catalogue is temporarily unavailable. Please refresh in a moment.</div>}

      {products === null ? (
        <div className="ss-grid">{skeletons}</div>
      ) : products.length === 0 && !error ? (
        <EmptyState title="Nothing matches that search" testId="catalog-empty">
          <p className="ss-muted">Try another word or clear the category filter.</p>
        </EmptyState>
      ) : (
        <div className="ss-grid" data-testid="product-grid">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
    </>
  );
}
