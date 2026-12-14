'use client';

import Link from 'next/link';
import { useState } from 'react';
import { formatPrice } from '@/lib/format';
import type { Product } from '@/lib/types';
import { ProductArt, Stars } from './ProductArt';
import { useShop } from './Providers';

export function ProductCard({ product }: { product: Product }) {
  const { addToCart } = useShop();
  const [busy, setBusy] = useState(false);

  return (
    <article className="ss-card ss-product" data-testid="product-card">
      <Link href={`/products/${product.id}`} aria-label={product.name}>
        <ProductArt category={product.category} accent={product.accent}>
          <span className="ss-badge ss-art__tag">{product.category}</span>
        </ProductArt>
      </Link>
      <div className="ss-product__body">
        <Link href={`/products/${product.id}`} className="ss-product__name">
          {product.name}
        </Link>
        <Stars rating={product.rating} />
        <div className="ss-product__foot">
          <span className="ss-price">{formatPrice(product.priceCents)}</span>
          <button
            className="ss-btn ss-btn--sm ss-btn--accent"
            disabled={busy || product.stock === 0}
            data-testid="add-to-cart"
            onClick={async () => {
              setBusy(true);
              await addToCart(product.id, product.name);
              setBusy(false);
            }}
          >
            {product.stock === 0 ? 'Sold out' : busy ? 'Adding…' : 'Add to cart'}
          </button>
        </div>
      </div>
    </article>
  );
}
