'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { ProductArt } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api } from '@/lib/api';
import { formatPrice, pluralize } from '@/lib/format';
import type { Cart } from '@/lib/types';

export default function CartPage() {
  const { user, sessionLoaded, setCartCount } = useShop();
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState(false);

  const apply = useCallback(
    (c: Cart) => {
      setCart(c);
      setCartCount(c.itemCount);
    },
    [setCartCount],
  );

  useEffect(() => {
    if (!sessionLoaded || !user) return;
    api
      .cart()
      .then(apply)
      .catch(() => setError(true));
  }, [sessionLoaded, user, apply]);

  if (sessionLoaded && !user) {
    return (
      <EmptyState title="Sign in to see your cart">
        <Link href="/login?next=/cart" className="ss-btn">
          Sign in
        </Link>
      </EmptyState>
    );
  }
  if (error) return <div className="ss-alert">Your cart is temporarily unavailable. Please try again shortly.</div>;
  if (!cart) return <div className="ss-skeleton" />;

  if (cart.items.length === 0) {
    return (
      <EmptyState title="Your cart is empty" testId="cart-empty">
        <p className="ss-muted">Good things are waiting in the shop.</p>
        <Link href="/" className="ss-btn ss-btn--accent">
          Browse products
        </Link>
      </EmptyState>
    );
  }

  return (
    <>
      <h1 className="ss-h1">Your cart</h1>
      <p className="ss-muted">{pluralize(cart.itemCount, 'item')}</p>
      <div className="ss-two-col" style={{ marginTop: 18 }}>
        <section className="ss-card ss-card--pad" data-testid="cart-items">
          {cart.items.map((item) => (
            <div key={item.productId} className="ss-line" data-testid="cart-line">
              <ProductArt category={item.category} accent={item.accent} />
              <div>
                <Link href={`/products/${item.productId}`} className="ss-product__name">
                  {item.name}
                </Link>
                <div className="ss-muted">{formatPrice(item.unitPriceCents)} each</div>
                <div className="ss-row" style={{ marginTop: 8 }}>
                  <div className="ss-stepper">
                    <button
                      aria-label={`Decrease ${item.name}`}
                      onClick={async () => apply(await api.setQuantity(item.productId, item.quantity - 1))}
                    >
                      −
                    </button>
                    <span data-testid="line-qty">{item.quantity}</span>
                    <button
                      aria-label={`Increase ${item.name}`}
                      disabled={item.quantity >= 10}
                      onClick={async () => apply(await api.setQuantity(item.productId, item.quantity + 1))}
                    >
                      +
                    </button>
                  </div>
                  <button className="ss-link-btn" onClick={async () => apply(await api.removeItem(item.productId))}>
                    Remove
                  </button>
                </div>
              </div>
              <strong>{formatPrice(item.lineTotalCents)}</strong>
            </div>
          ))}
        </section>

        <aside className="ss-card ss-card--pad ss-summary">
          <h2 className="ss-h2">Summary</h2>
          <div className="ss-summary__row">
            <span>Subtotal</span>
            <span>{formatPrice(cart.totalCents)}</span>
          </div>
          <div className="ss-summary__row">
            <span>Shipping</span>
            <span>Free</span>
          </div>
          <div className="ss-summary__total">
            <span>Total</span>
            <span data-testid="cart-total">{formatPrice(cart.totalCents)}</span>
          </div>
          <Link href="/checkout" className="ss-btn ss-btn--accent ss-btn--block" style={{ marginTop: 18 }} data-testid="checkout">
            Checkout
          </Link>
        </aside>
      </div>
    </>
  );
}
