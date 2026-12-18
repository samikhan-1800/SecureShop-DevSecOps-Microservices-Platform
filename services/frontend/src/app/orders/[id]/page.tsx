'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AddressBlock } from '@/components/AddressForm';
import { EmptyState } from '@/components/EmptyState';
import { ErrorCard, TwoColSkeleton } from '@/components/Feedback';
import { Icon } from '@/components/Icon';
import { ProductThumb } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api, ApiError } from '@/lib/api';
import {
  CUSTOMER_CANCELLABLE,
  errorMessage,
  formatDateTime,
  formatPrice,
  fulfilmentStep,
  FULFILMENT_STEPS,
  ORDER_STATUS_BADGE,
  ORDER_STATUS_LABEL,
  receiptNumber,
  shortId,
} from '@/lib/format';
import type { Order } from '@/lib/types';

const STEP_ICON = { PAID: 'card', PROCESSING: 'package', SHIPPED: 'truck', DELIVERED: 'check' } as const;

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, sessionLoaded, toast } = useShop();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!sessionLoaded) return;
    if (!user) {
      window.location.assign(`/login?next=/orders/${id}`);
      return;
    }
    setError(null);
    api.order(id).then(setOrder).catch(setError);
  }, [id, sessionLoaded, user, attempt]);

  if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
    return (
      <EmptyState title="Order not found">
        <p className="ss-muted" style={{ margin: 0 }}>
          It may belong to another account.
        </p>
        <Link href="/orders" className="ss-btn ss-btn--primary">
          My orders
        </Link>
      </EmptyState>
    );
  }
  if (error) return <ErrorCard error={error} title="This order is temporarily unavailable" onRetry={() => setAttempt((a) => a + 1)} />;
  if (!order) return <TwoColSkeleton />;

  const step = fulfilmentStep(order.status);
  const offPath = step < 0;
  const canCancel = CUSTOMER_CANCELLABLE.includes(order.status);
  const subtotal = order.subtotalCents ?? order.totalCents;
  const discount = order.discountCents ?? 0;

  const cancel = async () => {
    setCancelling(true);
    try {
      setOrder(await api.cancelOrder(order.id));
      toast('Your order has been cancelled. A confirmation e-mail is on its way.');
    } catch (err) {
      toast(errorMessage(err instanceof ApiError ? err.code : 'request_failed'));
    } finally {
      setCancelling(false);
      setConfirming(false);
    }
  };

  return (
    <>
      <nav className="ss-crumbs" aria-label="Breadcrumb">
        <Link href="/account">Account</Link>
        <span>/</span>
        <Link href="/orders">Orders</Link>
        <span>/</span>
        <span className="ss-crumbs__current">#{shortId(order.id)}</span>
      </nav>
      <div className="ss-page-head">
        <div>
          <h1 className="ss-h1" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            Order #{shortId(order.id)}
            <span className={`ss-badge ${ORDER_STATUS_BADGE[order.status] ?? ''}`} data-testid="order-detail-status">
              <span className="ss-dot" /> {ORDER_STATUS_LABEL[order.status]}
            </span>
          </h1>
          <p className="ss-muted" style={{ margin: '6px 0 0' }}>
            Placed {formatDateTime(order.createdAt)} · Receipt {receiptNumber(order)}
          </p>
        </div>
        <div className="ss-row" style={{ flexWrap: 'wrap' }}>
          {order.paymentId && (
            <>
              <a className="ss-btn ss-btn--ghost" href={api.receiptUrl(order.id)} target="_blank" rel="noreferrer" data-testid="receipt-view">
                <Icon name="eye" size={16} /> View receipt
              </a>
              <a className="ss-btn" href={api.receiptUrl(order.id, true)} data-testid="receipt-pdf">
                <Icon name="download" size={16} /> Download PDF
              </a>
            </>
          )}
        </div>
      </div>

      <section className="ss-card ss-card--pad" style={{ marginBottom: 20 }}>
        {offPath ? (
          <div className={`ss-alert${order.status === 'PENDING' ? ' ss-alert--info' : ''}`}>
            <Icon name={order.status === 'PENDING' ? 'loader' : 'alert'} size={18} />
            <span>
              {order.status === 'CANCELLED' && 'This order was cancelled. Any charge has been reversed.'}
              {order.status === 'REFUNDED' && 'This order was refunded. The amount is on its way back to your card.'}
              {order.status === 'PAYMENT_FAILED' && `Payment failed: ${errorMessage(order.failureReason ?? 'payment_declined')}`}
              {order.status === 'PENDING' && 'We are confirming your payment.'}
            </span>
          </div>
        ) : (
          <ol className="ss-tracker" aria-label="Delivery progress">
            {FULFILMENT_STEPS.map((s, i) => (
              <li key={s} className={i < step ? 'is-done' : i === step ? 'is-current' : ''}>
                <span className="ss-tracker__dot">
                  <Icon name={i < step ? 'check' : STEP_ICON[s as keyof typeof STEP_ICON]} size={16} />
                </span>
                <span className="ss-tracker__label">{s === 'PAID' ? 'Confirmed' : ORDER_STATUS_LABEL[s]}</span>
              </li>
            ))}
          </ol>
        )}
        {order.trackingNumber && (
          <p className="ss-muted" style={{ margin: '14px 0 0', fontSize: 14 }}>
            <Icon name="truck" size={15} style={{ display: 'inline', verticalAlign: '-3px' }} /> Tracking number{' '}
            <strong className="ss-mono">{order.trackingNumber}</strong>
          </p>
        )}
      </section>

      <div className="ss-two-col">
        <div className="ss-stack">
          <section className="ss-card ss-card--pad">
            <h2 className="ss-h3" style={{ marginBottom: 8 }}>
              Items
            </h2>
            <ul className="ss-order__items">
              {order.items.map((i) => (
                <li key={i.productId}>
                  <ProductThumb productId={i.productId} sku={i.sku} />
                  <span className="ss-order__item-name">
                    <Link href={`/products/${i.productId}`}>{i.name}</Link>
                    <span className="ss-subtle" style={{ display: 'block', fontSize: 13 }}>
                      {i.quantity} × {formatPrice(i.unitPriceCents)}
                      {(i.discountPercent ?? 0) > 0 && (
                        <>
                          {' '}
                          <s>{formatPrice(i.originalUnitPriceCents ?? i.unitPriceCents)}</s> <span className="ss-sale-text">-{i.discountPercent}%</span>
                        </>
                      )}
                    </span>
                  </span>
                  <span>{formatPrice(i.unitPriceCents * i.quantity)}</span>
                </li>
              ))}
            </ul>
          </section>
          {order.events && order.events.length > 0 && (
            <section className="ss-card ss-card--pad">
              <h2 className="ss-h3" style={{ marginBottom: 14 }}>
                Order history
              </h2>
              <ol className="ss-timeline">
                {[...order.events].reverse().map((e, idx) => (
                  <li key={`${e.status}-${e.createdAt}-${idx}`}>
                    <span className="ss-timeline__dot" />
                    <div>
                      <strong>{ORDER_STATUS_LABEL[e.status]}</strong>
                      <span className="ss-subtle">{formatDateTime(e.createdAt)}</span>
                      {e.note && <p className="ss-timeline__note">{e.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
        <aside className="ss-stack">
          <section className="ss-card ss-card--pad ss-summary">
            <h2 className="ss-h3">Payment</h2>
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
              <span>{order.shippingCents ? formatPrice(order.shippingCents) : 'Free'}</span>
            </div>
            <div className="ss-summary__total">
              <span>Total</span>
              <span>{formatPrice(order.totalCents)}</span>
            </div>
            <div className="ss-pay-method">
              <Icon name="card" size={18} />
              <span>{order.paymentLast4 ? `${order.paymentBrand ?? 'Card'} ending ${order.paymentLast4}` : order.paymentId ? 'Card payment' : 'Not charged'}</span>
            </div>
          </section>
          <section className="ss-card ss-card--pad">
            <h2 className="ss-h3" style={{ marginBottom: 10 }}>
              Delivery address
            </h2>
            {order.shippingAddress ? <AddressBlock a={order.shippingAddress} /> : <p className="ss-muted" style={{ margin: 0 }}>No address recorded for this order.</p>}
          </section>
          {canCancel && (
            <section className="ss-card ss-card--pad ss-stack" style={{ gap: 10 }}>
              <h2 className="ss-h3">Changed your mind?</h2>
              <p className="ss-muted" style={{ margin: 0, fontSize: 14 }}>
                You can cancel until the order ships. The charge is reversed straight away.
              </p>
              {confirming ? (
                <div className="ss-row">
                  <button type="button" className="ss-btn ss-btn--danger" onClick={cancel} disabled={cancelling} data-testid="cancel-confirm">
                    {cancelling ? <Icon name="loader" size={16} className="ss-spin" /> : <Icon name="x" size={16} />} Yes, cancel order
                  </button>
                  <button type="button" className="ss-btn ss-btn--ghost" onClick={() => setConfirming(false)} disabled={cancelling}>
                    Keep it
                  </button>
                </div>
              ) : (
                <button type="button" className="ss-btn" onClick={() => setConfirming(true)} data-testid="cancel-order">
                  Cancel order
                </button>
              )}
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
