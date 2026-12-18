'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AddressBlock, AddressFields } from '@/components/AddressForm';
import { Assurance, CheckoutSteps } from '@/components/CheckoutBits';
import { ErrorCard, TwoColSkeleton } from '@/components/Feedback';
import { Icon } from '@/components/Icon';
import { Lottie } from '@/components/Lottie';
import { ProductThumb } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api, ApiError } from '@/lib/api';
import { cardBrand, formatCardNumber, formatExpiry, TEST_CARD, validateCard, type CardForm } from '@/lib/card';
import { emptyAddress, errorMessage, formatPrice, receiptNumber, shortId, validateAddress } from '@/lib/format';
import type { Address, AddressInput, Cart, Order, ShippingAddress } from '@/lib/types';

const NEW = 'new';

function toShipping(a: AddressInput | Address): ShippingAddress {
  return {
    fullName: a.fullName.trim(),
    phone: a.phone.trim(),
    line1: a.line1.trim(),
    line2: a.line2?.trim() || null,
    city: a.city.trim(),
    state: a.state.trim(),
    postalCode: a.postalCode.trim(),
    country: a.country.trim(),
  };
}

export default function CheckoutPage() {
  const { user, sessionLoaded, setCartCount, toast } = useShop();
  const [cart, setCart] = useState<Cart | null>(null);
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [choice, setChoice] = useState<string>(NEW);
  const [draft, setDraft] = useState<AddressInput>(emptyAddress());
  const [saveAddress, setSaveAddress] = useState(true);
  const [addrErrors, setAddrErrors] = useState<Partial<Record<keyof AddressInput, string>>>({});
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
    setLoadError(null);
    Promise.all([api.cart(), api.addresses().catch(() => [] as Address[])])
      .then(([c, list]) => {
        setCart(c);
        setAddresses(list);
        const preferred = list.find((a) => a.isDefault) ?? list[0];
        setChoice(preferred ? preferred.id : NEW);
      })
      .catch(setLoadError);
  }, [sessionLoaded, user, attempt]);

  useEffect(() => {
    if (!user) return;
    setForm((f) => (f.name ? f : { ...f, name: user.name }));
    setDraft((d) => (d.fullName ? d : { ...d, fullName: user.name, phone: user.phone ?? '' }));
  }, [user]);

  const selected = useMemo(() => addresses?.find((a) => a.id === choice) ?? null, [addresses, choice]);

  if (order) {
    return (
      <>
        <CheckoutSteps step={4} />
        <div className="ss-card ss-state" style={{ maxWidth: 620 }} data-testid="order-success">
          <Lottie name="success" loop={false} className="ss-state__anim" label="Order confirmed" />
          <span className="ss-badge ss-badge--ok">
            <span className="ss-dot" /> Payment approved
          </span>
          <h1 className="ss-h1">Thank you for your order!</h1>
          <p className="ss-lead" style={{ textAlign: 'center' }}>
            Order <strong className="ss-mono" data-testid="order-id">{shortId(order.id)}</strong> · {formatPrice(order.totalCents)}
          </p>
          <p className="ss-muted" style={{ margin: 0, fontSize: 14, textAlign: 'center' }}>
            Receipt {receiptNumber(order)}. A confirmation e-mail is on its way to {user?.email}, and you will hear from us at every step until it arrives.
          </p>
          <div className="ss-row" style={{ justifyContent: 'center', marginTop: 10, flexWrap: 'wrap' }}>
            <Link href={`/orders/${order.id}`} className="ss-btn ss-btn--primary" data-testid="view-order">
              <Icon name="package" size={16} /> Track this order
            </Link>
            <a href={api.receiptUrl(order.id, true)} className="ss-btn">
              <Icon name="download" size={16} /> Download receipt
            </a>
            <Link href="/" className="ss-btn ss-btn--ghost">
              Keep shopping
            </Link>
          </div>
        </div>
      </>
    );
  }

  if (loadError) return <ErrorCard error={loadError} title="Checkout is temporarily unavailable" onRetry={() => setAttempt((a) => a + 1)} />;
  if (!cart || !addresses) return <TwoColSkeleton />;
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
  const addressReady = choice !== NEW || Object.keys(validateAddress({ ...draft, label: draft.label || 'Home' })).length === 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    let shipping: ShippingAddress;
    if (choice === NEW) {
      const found = validateAddress({ ...draft, label: draft.label || 'Home' });
      setAddrErrors(found);
      if (Object.keys(found).length) {
        setFailure('address_incomplete');
        document.getElementById('delivery')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      shipping = toShipping(draft);
    } else {
      shipping = toShipping(selected as Address);
    }
    const found = validateCard(form);
    setErrors(found);
    if (Object.keys(found).length) return;

    setSubmitting(true);
    setFailure(null);
    try {
      if (choice === NEW && saveAddress) {
        // Best effort: a failed save never blocks the purchase.
        try {
          const saved = await api.addAddress({ ...draft, label: draft.label || 'Home', isDefault: addresses!.length === 0 || draft.isDefault });
          setAddresses((list) => [...(list ?? []), saved]);
          setChoice(saved.id);
        } catch {
          toast('Your address could not be saved, but your order will still ship there.');
        }
      }
      const placed = await api.placeOrder(form, shipping);
      setOrder(placed);
      setCartCount(0);
      window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const subtotal = cart.subtotalCents ?? cart.totalCents;
  const discount = cart.discountCents ?? 0;

  return (
    <>
      <CheckoutSteps step={addressReady ? 3 : 2} />
      <div className="ss-page-head">
        <div>
          <h1 className="ss-h1">Checkout</h1>
          <p className="ss-muted" style={{ margin: '6px 0 0' }}>
            Where should we deliver, and how would you like to pay?
          </p>
        </div>
        <Link href="/cart" className="ss-btn ss-btn--ghost">
          <Icon name="arrow-left" size={16} /> Back to cart
        </Link>
      </div>
      <form className="ss-two-col" onSubmit={submit} noValidate>
        <div className="ss-stack">
          <section className="ss-card ss-card--pad ss-stack" id="delivery" aria-labelledby="delivery-title">
            <div className="ss-section-title">
              <span className="ss-step-num">1</span>
              <h2 className="ss-h3" id="delivery-title">
                Delivery address
              </h2>
            </div>
            {addresses.length > 0 && (
              <div className="ss-address-picks" role="radiogroup" aria-label="Saved addresses">
                {addresses.map((a) => (
                  <label key={a.id} className={`ss-address-pick${choice === a.id ? ' is-selected' : ''}`} data-testid="saved-address">
                    <input type="radio" name="address" checked={choice === a.id} onChange={() => setChoice(a.id)} />
                    <span className="ss-address-pick__head">
                      <Icon name="pin" size={15} /> {a.label}
                      {a.isDefault && <span className="ss-badge ss-badge--primary">Default</span>}
                    </span>
                    <AddressBlock a={a} />
                  </label>
                ))}
                <label className={`ss-address-pick ss-address-pick--new${choice === NEW ? ' is-selected' : ''}`}>
                  <input type="radio" name="address" checked={choice === NEW} onChange={() => setChoice(NEW)} data-testid="new-address" />
                  <span className="ss-address-pick__head">
                    <Icon name="plus" size={15} /> Deliver somewhere else
                  </span>
                </label>
              </div>
            )}
            {choice === NEW && (
              <>
                <AddressFields value={draft} errors={addrErrors} onChange={setDraft} showLabel={false} />
                <label className="ss-check">
                  <input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} />
                  Save this address to my account for next time
                </label>
              </>
            )}
          </section>

          <section className="ss-card ss-card--pad ss-stack" aria-labelledby="pay-title">
            <div className="ss-section-title">
              <span className="ss-step-num">2</span>
              <h2 className="ss-h3" id="pay-title">
                Payment
              </h2>
            </div>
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
                Demo payments only. Use <span className="ss-mono">{TEST_CARD}</span>. Nothing is charged and only the last four digits are kept for your receipt.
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
                <Icon name="x" size={18} /> {failure === 'address_incomplete' ? 'Please complete your delivery address.' : errorMessage(failure)}
                {failure === 'items_unavailable' && (
                  <Link href="/cart" className="ss-link" style={{ marginLeft: 6 }}>
                    Review cart
                  </Link>
                )}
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
          </section>
        </div>

        <aside className="ss-card ss-card--pad ss-summary">
          <h2 className="ss-h3">Order summary</h2>
          {cart.items.map((i) => (
            <div key={i.productId} className="ss-summary__row ss-summary__row--item">
              <ProductThumb productId={i.productId} imageUrl={i.imageUrl} sku={i.sku} />
              <span>
                {i.quantity} × {i.name}
              </span>
              <span>{formatPrice(i.lineTotalCents)}</span>
            </div>
          ))}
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
            <span>{formatPrice(cart.totalCents)}</span>
          </div>
          {choice !== NEW && selected && (
            <div className="ss-summary__ship">
              <span className="ss-label">Delivering to</span>
              <AddressBlock a={selected} />
            </div>
          )}
          <Assurance />
        </aside>
      </form>
    </>
  );
}
