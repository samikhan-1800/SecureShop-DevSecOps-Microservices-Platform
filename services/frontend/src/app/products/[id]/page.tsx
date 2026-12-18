'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { ErrorCard } from '@/components/Feedback';
import { Price } from '@/components/Price';
import { Icon } from '@/components/Icon';
import { ProductArt, Stars } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api, ApiError } from '@/lib/api';
import { formatPrice, pricing } from '@/lib/format';
import { productImage } from '@/lib/productImages';
import type { Product } from '@/lib/types';

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { addToCart } = useShop();
  const [product, setProduct] = useState<Product | null>(null);
  const [missing, setMissing] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setFailure(null);
    api
      .product(id)
      .then(setProduct)
      .catch((err) => (err instanceof ApiError && err.status === 404 ? setMissing(true) : setFailure(err)));
  }, [id, attempt]);

  if (missing) {
    return (
      <EmptyState title="Product not found">
        <p className="ss-muted" style={{ margin: 0 }}>
          It may have been removed from the catalogue.
        </p>
        <Link className="ss-btn ss-btn--primary" href="/">
          Back to the shop
        </Link>
      </EmptyState>
    );
  }
  if (failure) return <ErrorCard error={failure} title="We could not load this product" onRetry={() => setAttempt((a) => a + 1)} />;
  if (!product) {
    return (
      <div className="ss-detail" aria-busy="true">
        <div className="ss-skeleton" style={{ minHeight: 440 }} />
        <div className="ss-stack" style={{ gap: 16 }}>
          <span className="ss-bone" style={{ width: 90, height: 14 }} />
          <span className="ss-bone" style={{ width: '80%', height: 40 }} />
          <span className="ss-bone" style={{ width: 140, height: 16 }} />
          <span className="ss-bone" style={{ width: '100%', height: 70 }} />
          <span className="ss-bone" style={{ width: 200, height: 36 }} />
          <span className="ss-bone" style={{ width: 240, height: 52 }} />
        </div>
      </div>
    );
  }

  const price = pricing(product);
  const inStock = price.available;

  return (
    <>
      <nav className="ss-crumbs" aria-label="Breadcrumb">
        <Link href="/">Shop</Link>
        <span>/</span>
        <span>{product.category}</span>
        <span>/</span>
        <span className="ss-crumbs__current">{product.name}</span>
      </nav>
      <div className="ss-detail">
        <div className="ss-detail__media">
          <ProductArt category={product.category} image={productImage(product)} alt={product.name} eager>
            {price.onSale && <span className="ss-product__tags"><span className="ss-tag ss-tag--sale">-{price.discount}%</span></span>}
          </ProductArt>
        </div>
        <div className="ss-stack" style={{ gap: 18 }}>
          <span className="ss-eyebrow">{product.category}</span>
          <h1 className="ss-h1" data-testid="product-name">
            {product.name}
          </h1>
          <Stars rating={product.rating} showValue />
          <p className="ss-lead">{product.description}</p>
          <div className="ss-row" style={{ gap: 16 }}>
            <Price product={product} size={32} />
            {price.onSale && <span className="ss-badge ss-badge--sale">Save {formatPrice(price.savings)} · -{price.discount}%</span>}
            <span className={`ss-badge ${inStock ? 'ss-badge--ok' : 'ss-badge--bad'}`} data-testid="stock-badge">
              <span className="ss-dot" /> {inStock ? `${product.stock} in stock` : 'Out of stock'}
            </span>
          </div>
          <div className="ss-row">
            <button type="button"
              className="ss-btn ss-btn--primary ss-btn--lg"
              disabled={busy || !inStock}
              data-testid="add-to-cart"
              onClick={async () => {
                setBusy(true);
                await addToCart(product.id, product.name);
                setBusy(false);
              }}
            >
              <Icon name={busy ? 'loader' : 'bag'} size={17} className={busy ? 'ss-spin' : undefined} />
              {busy ? 'Adding…' : inStock ? 'Add to cart' : 'Currently unavailable'}
            </button>
            <Link href="/cart" className="ss-btn ss-btn--lg">
              View cart
            </Link>
          </div>
          <div className="ss-perks">
            <div>
              <Icon name="truck" size={18} />
              <strong>Free shipping</strong>
              On every order
            </div>
            <div>
              <Icon name="refresh" size={18} />
              <strong>30-day returns</strong>
              No questions asked
            </div>
            <div>
              <Icon name="shield-check" size={18} />
              <strong>Secure checkout</strong>
              Card data never stored
            </div>
          </div>
          <p className="ss-subtle ss-mono" style={{ margin: 0, fontSize: 12.5 }}>
            SKU {product.sku}
          </p>
        </div>
      </div>
    </>
  );
}
