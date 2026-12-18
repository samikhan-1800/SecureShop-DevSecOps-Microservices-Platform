'use client';

import Link from 'next/link';
import { useState, type CSSProperties } from 'react';
import { pricing } from '@/lib/format';
import { productImage } from '@/lib/productImages';
import type { Product } from '@/lib/types';
import { Icon } from './Icon';
import { Price } from './Price';
import { ProductArt, Stars } from './ProductArt';
import { useShop } from './Providers';

export function ProductCard({ product, index = 0 }: { product: Product; index?: number }) {
  const { addToCart } = useShop();
  const [busy, setBusy] = useState(false);
  const price = pricing(product);
  const soldOut = !price.available;
  const lowStock = !soldOut && product.stock <= 15;

  return (
    <article className="ss-product" data-testid="product-card" style={{ '--i': index } as CSSProperties}>
      <Link href={`/products/${product.id}`} aria-label={product.name} className="ss-product__media" tabIndex={-1}>
        <ProductArt category={product.category} image={productImage(product)} alt={product.name} eager={index < 4}>
          <span className="ss-product__tags">
            <span className="ss-tag">{product.category}</span>
            {price.onSale && !soldOut && <span className="ss-tag ss-tag--sale">-{price.discount}%</span>}
            {lowStock && <span className="ss-tag ss-tag--warm">Only {product.stock} left</span>}
            {soldOut && <span className="ss-tag ss-tag--muted">Sold out</span>}
          </span>
        </ProductArt>
      </Link>
      <div className="ss-product__body">
        <div className="ss-product__meta">
          <Stars rating={product.rating} showValue />
          <span className="ss-product__sku">{product.sku}</span>
        </div>
        <Link href={`/products/${product.id}`} className="ss-product__name">
          {product.name}
        </Link>
        <p className="ss-product__desc">{product.description}</p>
        <div className="ss-product__foot">
          <Price product={product} />
          <button
            type="button"
            className="ss-btn ss-btn--primary ss-btn--sm"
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
