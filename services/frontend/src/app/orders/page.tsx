'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { Icon } from '@/components/Icon';
import { ProductThumb } from '@/components/ProductArt';
import { useShop } from '@/components/Providers';
import { api } from '@/lib/api';
import { errorMessage, formatDate, formatPrice, ORDER_STATUS_LABEL, shortId } from '@/lib/format';
import type { Order } from '@/lib/types';

const badge: Record<Order['status'], string> = {
  PAID: 'ss-badge--ok',
  PENDING: 'ss-badge--warn',
  PAYMENT_FAILED: 'ss-badge--bad',
};

export default function OrdersPage() {
  const { user, sessionLoaded } = useShop();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!sessionLoaded || !user) return;
    api
      .orders()
      .then(setOrders)
      .catch(() => setError(true));
  }, [sessionLoaded, user]);

  if (sessionLoaded && !user) {
    return (
      <EmptyState title="Sign in to see your orders" animation="shield">
        <p className="ss-muted" style={{ margin: 0 }}>
          Your order history is private to your account.
        </p>
        <Link href="/login?next=/orders" className="ss-btn ss-btn--primary">
          Sign in <Icon name="arrow-right" size={16} />
        </Link>
      </EmptyState>
    );
  }
  if (error)
    return (
      <div className="ss-alert">
        <Icon name="activity" size={18} /> Your orders are temporarily unavailable.
      </div>
    );
  if (!orders) return <div className="ss-skeleton" />;
  if (orders.length === 0) {
    return (
      <EmptyState title="No orders yet" testId="orders-empty">
        <p className="ss-muted" style={{ margin: 0 }}>
          When you place an order it will show up here.
        </p>
        <Link href="/" className="ss-btn ss-btn--primary">
          Start shopping <Icon name="arrow-right" size={16} />
        </Link>
      </EmptyState>
    );
  }

  const spent = orders.filter((o) => o.status === 'PAID').reduce((sum, o) => sum + o.totalCents, 0);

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
          <span className="ss-badge">{formatPrice(spent)} paid</span>
        </div>
      </div>
      <div className="ss-stack" data-testid="orders">
        {orders.map((o) => (
          <article key={o.id} className="ss-card ss-card--pad ss-order" data-testid="order-row">
            <div className="ss-order__head">
              <span className="ss-icon-tile" style={{ width: 40, height: 40 }}>
                <Icon name="package" size={19} />
              </span>
              <div>
                <div className="ss-order__id">#{shortId(o.id)}</div>
                <div className="ss-subtle" style={{ fontSize: 13 }}>
                  {formatDate(o.createdAt)}
                </div>
              </div>
              <span className={`ss-badge ${badge[o.status]}`}>
                <span className="ss-dot" /> {ORDER_STATUS_LABEL[o.status] ?? o.status}
              </span>
              <span className="ss-spacer" />
              <span className="ss-price">{formatPrice(o.totalCents)}</span>
            </div>
            <ul className="ss-order__items">
              {o.items.map((i) => (
                <li key={i.productId}>
                  <ProductThumb productId={i.productId} />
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
          </article>
        ))}
      </div>
    </>
  );
}
