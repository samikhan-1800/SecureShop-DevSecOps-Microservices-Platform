'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { ErrorCard, ListSkeleton } from '@/components/Feedback';
import { Icon } from '@/components/Icon';
import { ProductThumb } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api } from '@/lib/api';
import { errorMessage, formatDate, formatPrice, ORDER_STATUS_BADGE, ORDER_STATUS_LABEL, shortId } from '@/lib/format';
import type { Order } from '@/lib/types';

const SPENT = new Set(['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED']);

export default function OrdersPage() {
  const { user, sessionLoaded } = useShop();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!sessionLoaded || !user) return;
    setError(null);
    api.orders().then(setOrders).catch(setError);
  }, [sessionLoaded, user, attempt]);

  if (sessionLoaded && !user) {
    return (
      <EmptyState title="Sign in to see your orders" animation="shield">
        <p className="ss-muted" style={{ margin: 0 }}>
          Your order history, receipts and tracking are private to your account.
        </p>
        <Link href="/login?next=/orders" className="ss-btn ss-btn--primary">
          Sign in <Icon name="arrow-right" size={16} />
        </Link>
      </EmptyState>
    );
  }
  if (error) return <ErrorCard error={error} title="Your orders are temporarily unavailable" onRetry={() => setAttempt((a) => a + 1)} />;
  if (!orders) return <ListSkeleton rows={3} />;
  if (orders.length === 0) {
    return (
      <EmptyState title="No orders yet" testId="orders-empty">
        <p className="ss-muted" style={{ margin: 0 }}>
          When you place an order it will show up here, with tracking and a downloadable receipt.
        </p>
        <Link href="/" className="ss-btn ss-btn--primary">
          Start shopping <Icon name="arrow-right" size={16} />
        </Link>
      </EmptyState>
    );
  }

  const spent = orders.filter((o) => SPENT.has(o.status)).reduce((sum, o) => sum + o.totalCents, 0);

  return (
    <>
      <div className="ss-page-head">
        <div>
          <span className="ss-eyebrow">Account</span>
          <h1 className="ss-h1" style={{ marginTop: 8 }}>
            My orders
          </h1>
        </div>
        <div className="ss-row">
          <span className="ss-badge ss-badge--primary">{orders.length} orders</span>
          <span className="ss-badge">{formatPrice(spent)} spent</span>
          <Link href="/account" className="ss-btn ss-btn--ghost ss-btn--sm">
            <Icon name="user" size={15} /> My account
          </Link>
        </div>
      </div>
      <div className="ss-stack" data-testid="orders">
        {orders.map((o) => (
          <article key={o.id} className="ss-card ss-card--pad ss-order" data-testid="order-row">
            <div className="ss-order__head">
              <span className="ss-icon-tile" style={{ width: 40, height: 40 }}>
                <Icon name={o.status === 'SHIPPED' ? 'truck' : 'package'} size={19} />
              </span>
              <div>
                <Link href={`/orders/${o.id}`} className="ss-order__id">
                  #{shortId(o.id)}
                </Link>
                <div className="ss-subtle" style={{ fontSize: 13 }}>
                  {formatDate(o.createdAt)}
                </div>
              </div>
              <span className={`ss-badge ${ORDER_STATUS_BADGE[o.status] ?? ''}`} data-testid="order-status">
                <span className="ss-dot" /> {ORDER_STATUS_LABEL[o.status] ?? o.status}
              </span>
              <span className="ss-spacer" />
              <span className="ss-price">{formatPrice(o.totalCents)}</span>
            </div>
            <ul className="ss-order__items">
              {o.items.map((i) => (
                <li key={i.productId}>
                  <ProductThumb productId={i.productId} sku={i.sku} />
                  <span className="ss-order__item-name">
                    {i.quantity} × {i.name}
                  </span>
                  <span>{formatPrice(i.unitPriceCents * i.quantity)}</span>
                </li>
              ))}
            </ul>
            {o.failureReason && (
              <p className="ss-muted" style={{ margin: '12px 0 0', fontSize: 14 }}>
                {errorMessage(o.failureReason)}
              </p>
            )}
            <div className="ss-order__actions">
              {o.trackingNumber && (
                <span className="ss-subtle ss-mono" style={{ fontSize: 13 }}>
                  Tracking {o.trackingNumber}
                </span>
              )}
              <span className="ss-spacer" />
              {o.paymentId && (
                <a className="ss-btn ss-btn--ghost ss-btn--sm" href={api.receiptUrl(o.id, true)} data-testid="receipt-download">
                  <Icon name="download" size={15} /> Receipt
                </a>
              )}
              <Link className="ss-btn ss-btn--sm" href={`/orders/${o.id}`} data-testid="order-details">
                Details <Icon name="arrow-right" size={15} />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
