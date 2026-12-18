'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { Assurance, CheckoutSteps } from '@/components/CheckoutBits';
import { ErrorCard, ListSkeleton } from '@/components/Feedback';
import { Icon } from '@/components/Icon';
import { ProductArt } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api, ApiError } from '@/lib/api';
import { errorMessage, formatPrice, pluralize } from '@/lib/format';
import { productImage } from '@/lib/productImages';
import type { Cart } from '@/lib/types';

export default function CartPage() {
  const { user, sessionLoaded, setCartCount, toast } = useShop();
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const apply = useCallback(
    (c: Cart) => {
      setCart(c);
      setCartCount(c.itemCount);
    },
    [setCartCount],
  );

  useEffect(() => {
    if (!sessionLoaded || !user) return;
    setError(null);
    api
      .cart()
      .then(apply)
      .catch(setError);
  }, [sessionLoaded, user, apply, attempt]);

  /** Every cart mutation: line spinner, friendly error, never an unhandled rejection. */
  const mutate = async (productId: string, run: () => Promise<Cart>) => {
    setPending(productId);
    try {
      apply(await run());
    } catch (err) {
      toast(err instanceof ApiError ? errorMessage(err.code) : 'Could not update your cart - please try again');
    } finally {
      setPending(null);
    }
  };

  if (sessionLoaded && !user) {
    return (
      <EmptyState title="Sign in to see your cart" animation="shield">
        <p className="ss-muted" style={{ margin: 0 }}>
          Your basket is saved to your account, so it follows you across devices.
        </p>
        <Link href="/login?next=/cart" className="ss-btn ss-btn--primary">
          Sign in <Icon name="arrow-right" size={16} />
        </Link>
      </EmptyState>
    );
  }
  if (error && !cart) return <ErrorCard error={error} title="Your cart is temporarily unavailable" onRetry={() => setAttempt((a) => a + 1)} />;
  if (!cart) return <ListSkeleton rows={2} />;

  if (cart.items.length === 0) {
    return (
      <EmptyState title="Your cart is empty" testId="cart-empty">
        <p className="ss-muted" style={{ margin: 0 }}>
          Good things are waiting in the shop.
        </p>
        <Link href="/" className="ss-btn ss-btn--primary">
          Browse products <Icon name="arrow-right" size={16} />
        </Link>
      </EmptyState>
    );
  }

  const subtotal = cart.subtotalCents ?? cart.totalCents;
  const discount = cart.discountCents ?? 0;
  const blocked = cart.allAvailable === false;

  return (
    <>
      <CheckoutSteps step={1} />
      <div className="ss-page-head">
        <div>
          <h1 className="ss-h1">Your cart</h1>
          <p className="ss-muted" style={{ margin: '6px 0 0' }}>
            {pluralize(cart.itemCount, 'item')} ready for checkout
          </p>
        </div>
        <Link href="/" className="ss-btn ss-btn--ghost">
          <Icon name="arrow-left" size={16} /> Continue shopping
        </Link>
      </div>
      <div className="ss-two-col">
        <section className="ss-card ss-card--pad" data-testid="cart-items">
          {blocked && (
            <div className="ss-alert" style={{ marginBottom: 14 }} role="alert" data-testid="cart-unavailable">
              <Icon name="alert" size={18} /> Some items are out of stock or no longer available. Remove them or lower the quantity to check out.
            </div>
          )}
          {cart.items.map((item) => {
            const onSale = (item.discountPercent ?? 0) > 0;
            const unavailable = item.available === false;
            const busy = pending === item.productId;
            return (
              <div key={item.productId} className={`ss-line${unavailable ? ' ss-line--unavailable' : ''}`} data-testid="cart-line" aria-busy={busy}>
                <ProductArt category={item.category} image={productImage(item)} alt="" />
                <div>
                  <Link href={`/products/${item.productId}`} className="ss-product__name">
                    {item.name}
                  </Link>
                  <div className="ss-subtle" style={{ fontSize: 13.5 }}>
                    {item.category} · {formatPrice(item.unitPriceCents)} each
                    {onSale && (
                      <>
                        {' '}
                        <s>{formatPrice(item.originalUnitPriceCents ?? item.unitPriceCents)}</s> <span className="ss-sale-text">-{item.discountPercent}%</span>
                      </>
                    )}
                  </div>
                  {unavailable && (
                    <div className="ss-line__warn">
                      <Icon name="alert" size={14} />
                      {item.stock && item.stock > 0 ? `Only ${item.stock} left - lower the quantity` : 'Out of stock'}
                    </div>
                  )}
                  <div className="ss-row" style={{ marginTop: 10 }}>
                    <div className="ss-stepper">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.name}`}
                        disabled={busy}
                        onClick={() => mutate(item.productId, () => api.setQuantity(item.productId, item.quantity - 1))}
                      >
                        −
                      </button>
                      <span data-testid="line-qty">{busy ? <Icon name="loader" size={14} className="ss-spin" /> : item.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.name}`}
                        disabled={busy || item.quantity >= 10 || unavailable || (item.stock !== undefined && item.quantity >= item.stock)}
                        onClick={() => mutate(item.productId, () => api.setQuantity(item.productId, item.quantity + 1))}
                      >
                        +
                      </button>
                    </div>
                    <button type="button" className="ss-link-btn" disabled={busy} onClick={() => mutate(item.productId, () => api.removeItem(item.productId))}>
                      Remove
                    </button>
                  </div>
                </div>
                <span className="ss-line__total">{formatPrice(item.lineTotalCents)}</span>
              </div>
            );
          })}
        </section>

        <aside className="ss-card ss-card--pad ss-summary">
          <h2 className="ss-h3">Order summary</h2>
          <div className="ss-summary__row">
            <span>Subtotal</span>
            <span>{formatPrice(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="ss-summary__row ss-summary__row--save">
              <span>Discounts</span>
              <span>-{formatPrice(discount)}</span>
            </div>
          )}
          <div className="ss-summary__row">
            <span>Shipping</span>
            <span style={{ color: 'var(--ok-ink)', fontWeight: 600 }}>Free</span>
          </div>
          <div className="ss-summary__total">
            <span>Total</span>
            <span data-testid="cart-total">{formatPrice(cart.totalCents)}</span>
          </div>
          {blocked ? (
            <button type="button" className="ss-btn ss-btn--primary ss-btn--lg ss-btn--block" style={{ marginTop: 6 }} disabled data-testid="checkout">
              <Icon name="lock" size={16} /> Resolve unavailable items
            </button>
          ) : (
            <Link href="/checkout" className="ss-btn ss-btn--primary ss-btn--lg ss-btn--block" style={{ marginTop: 6 }} data-testid="checkout">
              <Icon name="lock" size={16} /> Secure checkout
            </Link>
          )}
          <Assurance />
        </aside>
      </div>
    </>
  );
}
