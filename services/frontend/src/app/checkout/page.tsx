'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Assurance, CheckoutSteps } from '@/components/CheckoutBits';
import { Icon } from '@/components/Icon';
import { Lottie } from '@/components/Lottie';
import { ProductThumb } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api, ApiError } from '@/lib/api';
import { cardBrand, formatCardNumber, formatExpiry, TEST_CARD, validateCard, type CardForm } from '@/lib/card';
import { errorMessage, formatPrice, shortId } from '@/lib/format';
import type { Cart, Order } from '@/lib/types';

export default function CheckoutPage() {
  const { user, sessionLoaded, setCartCount } = useShop();
  const [cart, setCart] = useState<Cart | null>(null);
  const [form, setForm] = useState<CardForm>({ number: '', expiry: '', cvc: '', name: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof CardForm, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [order, setOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (!sessionLoaded) return;
    if (!user) {
      window.location.assign('/login?next=/checkout');
      return;
    }
    api
      .cart()
      .then(setCart)
      .catch(() => setFailure('upstream_unavailable'));
  }, [sessionLoaded, user]);

  useEffect(() => {
    if (user && !form.name) setForm((f) => ({ ...f, name: user.name }));
  }, [user, form.name]);

  if (order) {
    return (
      <>
        <CheckoutSteps step={3} />
        <div className="ss-card ss-state" style={{ maxWidth: 580 }} data-testid="order-success">
          <Lottie name="success" loop={false} className="ss-state__anim" label="Order confirmed" />
          <span className="ss-badge ss-badge--ok">
            <span className="ss-dot" /> Payment approved
          </span>
          <h1 className="ss-h1">Thank you for your order!</h1>
          <p className="ss-lead" style={{ textAlign: 'center' }}>
            Order <strong className="ss-mono" data-testid="order-id">{shortId(order.id)}</strong> · {formatPrice(order.totalCents)}
          </p>
          <p className="ss-muted" style={{ margin: 0, fontSize: 14 }}>
            A confirmation has been sent through Amazon SNS. You can track it any time under My orders.
          </p>
          <div className="ss-row" style={{ justifyContent: 'center', marginTop: 10 }}>
            <Link href="/orders" className="ss-btn ss-btn--primary">
              <Icon name="package" size={16} /> View my orders
            </Link>
            <Link href="/" className="ss-btn">
              Keep shopping
            </Link>
          </div>
        </div>
      </>
    );
  }

  if (!cart) return <div className="ss-skeleton" />;
  if (cart.items.length === 0) {
    return (
      <div className="ss-card ss-state">
        <Lottie name="empty" className="ss-state__anim" />
        <h1 className="ss-h2">Your cart is empty</h1>
        <Link href="/" className="ss-btn ss-btn--primary">
          Back to the shop
        </Link>
      </div>
    );
  }

  const update = (key: keyof CardForm, value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = validateCard(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSubmitting(true);
    setFailure(null);
    try {
      const placed = await api.placeOrder(form);
      setOrder(placed);
      setCartCount(0);
    } catch (err) {
      const code = err instanceof ApiError ? String(err.body.reason ?? err.code) : 'request_failed';
      setFailure(code);
    } finally {
      setSubmitting(false);
    }
  }

  const field = (key: keyof CardForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, span2 = false) => (
    <label className={`ss-field ${span2 ? 'ss-span-2' : ''}`}>
      <span className="ss-label">{label}</span>
      <input
        className="ss-input"
        value={form[key]}
        aria-invalid={Boolean(errors[key])}
        data-testid={`card-${key}`}
        {...props}
        onChange={(e) =>
          update(key, key === 'number' ? formatCardNumber(e.target.value) : key === 'expiry' ? formatExpiry(e.target.value) : e.target.value)
        }
      />
      {errors[key] && <span className="ss-field__error">{errors[key]}</span>}
    </label>
  );

  return (
    <>
      <CheckoutSteps step={2} />
      <div className="ss-page-head">
        <div>
          <h1 className="ss-h1">Payment</h1>
          <p className="ss-muted" style={{ margin: '6px 0 0' }}>
            Complete your purchase securely.
          </p>
        </div>
        <Link href="/cart" className="ss-btn ss-btn--ghost">
          <Icon name="arrow-left" size={16} /> Back to cart
        </Link>
      </div>
      <div className="ss-two-col">
        <form className="ss-card ss-card--pad ss-stack" onSubmit={submit} noValidate>
          <div className="ss-card-preview" aria-hidden>
            <span className="ss-row" style={{ justifyContent: 'space-between' }}>
              <span className="ss-card-preview__chip" />
              <span style={{ fontSize: 13, fontWeight: 700 }}>{cardBrand(form.number).toUpperCase()}</span>
            </span>
            <span className="ss-card-preview__num">{form.number || '•••• •••• •••• ••••'}</span>
            <span className="ss-row" style={{ fontSize: 12.5 }}>
              <span>{(form.name || 'YOUR NAME').toUpperCase()}</span>
              <span className="ss-spacer" />
              <span>{form.expiry || 'MM/YY'}</span>
            </span>
          </div>
          <div className="ss-alert ss-alert--info">
            <Icon name="shield-check" size={18} />
            <span>
              Demo payments only. Use <span className="ss-mono">{TEST_CARD}</span>. Nothing is charged and card numbers are never
              stored.
            </span>
          </div>
          <div className="ss-form-grid">
            {field('number', 'Card number', { inputMode: 'numeric', autoComplete: 'cc-number', placeholder: TEST_CARD }, true)}
            {field('expiry', 'Expiry', { inputMode: 'numeric', autoComplete: 'cc-exp', placeholder: 'MM/YY' })}
            {field('cvc', 'CVC', { inputMode: 'numeric', autoComplete: 'cc-csc', placeholder: '123', maxLength: 4 })}
            {field('name', 'Name on card', { autoComplete: 'cc-name' }, true)}
          </div>
          {failure && (
            <div className="ss-alert" role="alert" data-testid="checkout-error">
              <Icon name="x" size={18} /> {errorMessage(failure)}
            </div>
          )}
          <button type="submit" className="ss-btn ss-btn--primary ss-btn--lg ss-btn--block" disabled={submitting} data-testid="place-order">
            {submitting ? (
              <>
                <Icon name="loader" size={17} className="ss-spin" /> Processing…
              </>
            ) : (
              <>
                <Icon name="lock" size={17} /> Pay {formatPrice(cart.totalCents)}
              </>
            )}
          </button>
        </form>

        <aside className="ss-card ss-card--pad ss-summary">
          <h2 className="ss-h3">Order summary</h2>
          {cart.items.map((i) => (
            <div key={i.productId} className="ss-summary__row ss-summary__row--item">
              <ProductThumb productId={i.productId} />
              <span>
                {i.quantity} × {i.name}
              </span>
              <span>{formatPrice(i.lineTotalCents)}</span>
            </div>
          ))}
          <div className="ss-summary__row">
            <span>Shipping</span>
            <span style={{ color: 'var(--ok-ink)', fontWeight: 600 }}>Free</span>
          </div>
          <div className="ss-summary__total">
            <span>Total</span>
            <span>{formatPrice(cart.totalCents)}</span>
          </div>
          <Assurance />
        </aside>
      </div>
    </>
  );
}
