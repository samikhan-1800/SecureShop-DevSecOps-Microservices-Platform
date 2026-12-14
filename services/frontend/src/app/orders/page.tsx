'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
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
      <EmptyState title="Sign in to see your orders">
        <Link href="/login?next=/orders" className="ss-btn">
          Sign in
        </Link>
      </EmptyState>
    );
  }
  if (error) return <div className="ss-alert">Your orders are temporarily unavailable.</div>;
  if (!orders) return <div className="ss-skeleton" />;
  if (orders.length === 0) {
    return (
      <EmptyState title="No orders yet" testId="orders-empty">
        <Link href="/" className="ss-btn ss-btn--accent">
          Start shopping
        </Link>
      </EmptyState>
    );
  }

  return (
    <>
      <h1 className="ss-h1">My orders</h1>
      <div className="ss-stack" style={{ marginTop: 18 }} data-testid="orders">
        {orders.map((o) => (
          <article key={o.id} className="ss-card ss-card--pad ss-order" data-testid="order-row">
            <div className="ss-order__head">
              <strong className="ss-mono">#{shortId(o.id)}</strong>
              <span className="ss-muted">{formatDate(o.createdAt)}</span>
              <span className={`ss-badge ${badge[o.status]}`}>
                <span className="ss-dot" /> {ORDER_STATUS_LABEL[o.status] ?? o.status}
              </span>
              <span className="ss-spacer" />
              <strong>{formatPrice(o.totalCents)}</strong>
            </div>
            <ul className="ss-order__items">
              {o.items.map((i) => (
                <li key={i.productId}>
                  {i.quantity} × {i.name} - {formatPrice(i.unitPriceCents * i.quantity)}
                </li>
              ))}
            </ul>
            {o.failureReason && <p className="ss-muted">{errorMessage(o.failureReason)}</p>}
          </article>
        ))}
      </div>
    </>
  );
}
