'use client';

import Link from 'next/link';
import { useState, type CSSProperties } from 'react';
import { formatPrice } from '@/lib/format';
import type { Product } from '@/lib/types';
import { Icon } from './Icon';
import { ProductArt, Stars } from './ProductArt';
import { useShop } from './Providers';

export function ProductCard({ product, index = 0 }: { product: Product; index?: number }) {
  const { addToCart } = useShop();
  const [busy, setBusy] = useState(false);
  const soldOut = product.stock === 0;

  return (
    <article className="ss-card ss-product" data-testid="product-card" style={{ '--i': index } as CSSProperties}>
      <Link href={`/products/${product.id}`} aria-label={product.name} className="ss-product__media">
        <ProductArt category={product.category}>
          <span className="ss-badge ss-art__tag">{product.category}</span>
        </ProductArt>
      </Link>
      <div className="ss-product__body">
        <div className="ss-row" style={{ justifyContent: 'space-between', gap: 8 }}>
          <Stars rating={product.rating} showValue />
          {product.stock > 0 && product.stock <= 10 && <span className="ss-stock-low">Only {product.stock} left</span>}
        </div>
        <Link href={`/products/${product.id}`} className="ss-product__name">
          {product.name}
        </Link>
        <p className="ss-product__desc">{product.description}</p>
        <div className="ss-product__foot">
          <span className="ss-price">{formatPrice(product.priceCents)}</span>
          <button type="button"
            className="ss-btn ss-btn--sm ss-btn--primary"
            disabled={busy || soldOut}
            data-testid="add-to-cart"
            onClick={async () => {
              setBusy(true);
              await addToCart(product.id, product.name);
              setBusy(false);
            }}
          >
            {!soldOut && <Icon name={busy ? 'loader' : 'bag'} size={15} className={busy ? 'ss-spin' : undefined} />}
            {soldOut ? 'Sold out' : busy ? 'Adding…' : 'Add to cart'}
          </button>
        </div>
      </div>
    </article>
  );
}
