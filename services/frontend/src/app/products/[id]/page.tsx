'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ProductArt, Stars } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import type { Product } from '@/lib/types';

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { addToCart } = useShop();
  const [product, setProduct] = useState<Product | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .product(id)
      .then(setProduct)
      .catch(() => setMissing(true));
  }, [id]);

  if (missing) {
    return (
      <div className="ss-state">
        <h1 className="ss-h1">Product not found</h1>
        <Link className="ss-btn" href="/">
          Back to the shop
        </Link>
      </div>
    );
  }
  if (!product) return <div className="ss-skeleton" style={{ minHeight: 420 }} />;

  return (
    <div className="ss-detail">
      <ProductArt category={product.category} accent={product.accent} />
      <div className="ss-stack">
        <Link href="/" className="ss-muted">
          ← All products
        </Link>
        <span className="ss-eyebrow">{product.category}</span>
        <h1 className="ss-h1" data-testid="product-name">
          {product.name}
        </h1>
        <Stars rating={product.rating} />
        <p className="ss-lead">{product.description}</p>
        <div className="ss-row">
          <span className="ss-price" style={{ fontSize: 28 }}>
            {formatPrice(product.priceCents)}
          </span>
          <span className={`ss-badge ${product.stock > 0 ? 'ss-badge--ok' : 'ss-badge--bad'}`}>
            <span className="ss-dot" /> {product.stock > 0 ? `${product.stock} in stock` : 'Sold out'}
          </span>
        </div>
        <div className="ss-row">
          <button
            className="ss-btn ss-btn--accent"
            disabled={busy || product.stock === 0}
            data-testid="add-to-cart"
            onClick={async () => {
              setBusy(true);
              await addToCart(product.id, product.name);
              setBusy(false);
            }}
          >
            {busy ? 'Adding…' : 'Add to cart'}
          </button>
          <Link href="/cart" className="ss-btn ss-btn--ghost">
            View cart
          </Link>
        </div>
        <p className="ss-muted ss-mono">SKU {product.sku}</p>
      </div>
    </div>
  );
}
