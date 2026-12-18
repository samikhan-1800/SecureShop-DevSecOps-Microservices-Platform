'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { OrderBadge } from '@/components/StatusBadge';
import { Button, EmptyState, ErrorState, PageHead, TableSkeleton, useDebounced, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime, money, ORDER_STATUS_LABEL, shortId } from '@/lib/format';
import { ORDER_STATUSES, type OrderStatus } from '@/lib/types';

const PAGE_SIZE = 20;
const FILTERS: (OrderStatus | 'ALL')[] = ['ALL', 'PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED', 'PAYMENT_FAILED'];

export default function OrdersPage() {
  const router = useRouter();
  const [status, setStatus] = useState<OrderStatus | 'ALL'>('ALL');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const query = useDebounced(q.trim());
  useEffect(() => setPage(1), [status, query]);
  const { data, error, loading, reload } = useLoad(
    () => api.orders({ status: status === 'ALL' ? undefined : status, q: query || undefined, page, pageSize: PAGE_SIZE }),
    [status, query, page],
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHead
        title="Orders"
        sub="Move orders through fulfilment. The customer is e-mailed on every status change."
        actions={
          <Button variant="ghost" icon="refresh" busy={loading && !!data} onClick={reload}>
            Refresh
          </Button>
        }
      />
      <section className="card">
        <div className="toolbar">
          <div className="search">
            <Icon name="search" size={16} />
            <input className="input" placeholder="Search by customer, e-mail or order #" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search orders" />
          </div>
          <div className="seg" role="group" aria-label="Filter by status">
            {FILTERS.filter((f) => f === 'ALL' || ORDER_STATUSES.includes(f)).map((f) => (
              <button type="button" key={f} aria-pressed={status === f} onClick={() => setStatus(f)}>
                {f === 'ALL' ? 'All' : ORDER_STATUS_LABEL[f]}
              </button>
            ))}
          </div>
        </div>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Placed</th>
                  <th>Items</th>
                  <th>Status</th>
                  <th className="right">Total</th>
                </tr>
              </thead>
              {loading && !data ? (
                <TableSkeleton cols={6} />
              ) : (
                <tbody style={{ opacity: loading ? 0.6 : 1 }}>
                  {data?.items.map((o) => (
                    <tr key={o.id} className="is-link" onClick={() => router.push(`/orders/${o.id}`)} data-testid="admin-order-row">
                      <td>
                        <span className="cell-main mono">#{shortId(o.id)}</span>
                      </td>
                      <td>
                        <div className="cell-main">{o.customerName || '—'}</div>
                        <div className="cell-sub">{o.customerEmail}</div>
                      </td>
                      <td>{dateTime(o.createdAt)}</td>
                      <td className="num">{o.items.reduce((n, i) => n + i.quantity, 0)}</td>
                      <td>
                        <OrderBadge status={o.status} />
                      </td>
                      <td className="right num cell-main">{money(o.totalCents)}</td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
            {data && data.items.length === 0 && (
              <EmptyState icon="receipt" title="No orders match">
                {query || status !== 'ALL' ? 'Try a different search or status filter.' : 'Orders appear here as soon as customers check out.'}
              </EmptyState>
            )}
          </div>
        )}
        {data && data.total > 0 && (
          <div className="pager">
            <span>
              {data.total} order{data.total === 1 ? '' : 's'} · page {page} of {pages}
            </span>
            <div>
              <Button variant="ghost" size="sm" icon="arrow-left" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="ghost" size="sm" disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
