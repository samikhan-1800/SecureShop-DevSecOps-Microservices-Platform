'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { Assurance, CheckoutSteps } from '@/components/CheckoutBits';
import { Icon } from '@/components/Icon';
import { ProductArt } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api } from '@/lib/api';
import { formatPrice, pluralize } from '@/lib/format';
import { productImage } from '@/lib/productImages';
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
  if (error)
    return (
      <div className="ss-alert">
        <Icon name="activity" size={18} /> Your cart is temporarily unavailable. Please try again shortly.
      </div>
    );
  if (!cart) return <div className="ss-skeleton" />;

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
          {cart.items.map((item) => (
            <div key={item.productId} className="ss-line" data-testid="cart-line">
              <ProductArt category={item.category} image={productImage(item)} alt="" />
              <div>
                <Link href={`/products/${item.productId}`} className="ss-product__name">
                  {item.name}
                </Link>
                <div className="ss-subtle" style={{ fontSize: 13.5 }}>
                  {item.category} · {formatPrice(item.unitPriceCents)} each
                </div>
                <div className="ss-row" style={{ marginTop: 10 }}>
                  <div className="ss-stepper">
                    <button type="button"
                      aria-label={`Decrease ${item.name}`}
                      onClick={async () => apply(await api.setQuantity(item.productId, item.quantity - 1))}
                    >
                      −
                    </button>
                    <span data-testid="line-qty">{item.quantity}</span>
                    <button type="button"
                      aria-label={`Increase ${item.name}`}
                      disabled={item.quantity >= 10}
                      onClick={async () => apply(await api.setQuantity(item.productId, item.quantity + 1))}
                    >
                      +
                    </button>
                  </div>
                  <button type="button" className="ss-link-btn" onClick={async () => apply(await api.removeItem(item.productId))}>
                    Remove
                  </button>
                </div>
              </div>
              <span className="ss-line__total">{formatPrice(item.lineTotalCents)}</span>
            </div>
          ))}
        </section>

        <aside className="ss-card ss-card--pad ss-summary">
          <h2 className="ss-h3">Order summary</h2>
          <div className="ss-summary__row">
            <span>Subtotal</span>
            <span>{formatPrice(cart.totalCents)}</span>
          </div>
          <div className="ss-summary__row">
            <span>Shipping</span>
            <span style={{ color: 'var(--ok-ink)', fontWeight: 600 }}>Free</span>
          </div>
          <div className="ss-summary__total">
            <span>Total</span>
            <span data-testid="cart-total">{formatPrice(cart.totalCents)}</span>
          </div>
          <Link href="/checkout" className="ss-btn ss-btn--primary ss-btn--lg ss-btn--block" style={{ marginTop: 6 }} data-testid="checkout">
            <Icon name="lock" size={16} /> Secure checkout
          </Link>
          <Assurance />
        </aside>
      </div>
    </>
  );
}
