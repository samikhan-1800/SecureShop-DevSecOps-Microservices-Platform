'use client';

import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { RevenueChart } from '@/components/RevenueChart';
import { OrderBadge } from '@/components/StatusBadge';
import { Thumb } from '@/components/Thumb';
import { Alert, Button, ErrorState, PageHead, Skeleton, StatCard, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { money, ORDER_STATUS_LABEL, relativeTime, stockLevel } from '@/lib/format';
import { ORDER_STATUSES, type Overview } from '@/lib/types';

function SectionError({ what, code }: { what: string; code: string }) {
  return (
    <Alert tone="warn">
      <b>{what} unavailable.</b> The rest of the dashboard still works ({code}).
    </Alert>
  );
}

export default function Dashboard() {
  const { data, error, loading, reload } = useLoad<Overview>(() => api.overview(), []);

  if (error && !data) {
    return (
      <>
        <PageHead title="Dashboard" />
        <div className="card">
          <ErrorState error={error} onRetry={reload} />
        </div>
      </>
    );
  }

  const o = data?.orders.data;
  const u = data?.users.data;
  const p = data?.products.data;
  const busy = loading && !data;
  const lowStock = (p?.items ?? []).filter((x) => x.status !== 'ARCHIVED' && x.stock <= 10).sort((a, b) => a.stock - b.stock).slice(0, 5);
  const maxStatus = Math.max(1, ...ORDER_STATUSES.map((s) => o?.byStatus[s] ?? 0));

  return (
    <>
      <PageHead
        title="Dashboard"
        sub={o ? `Last ${o.windowDays} days of trading` : 'Store performance at a glance'}
        actions={
          <Button variant="ghost" icon="refresh" busy={loading && !!data} onClick={reload}>
            Refresh
          </Button>
        }
      />
      {data?.orders.error && <SectionError what="Order figures" code={data.orders.error} />}
      <div className="grid grid--stats" style={{ marginTop: data?.orders.error ? 14 : 0 }}>
        <StatCard label="Revenue" icon="card" tone="accent" loading={busy} value={o ? money(o.revenueCents) : '—'} sub={o ? `${o.paidOrders} paid orders` : 'No data'} />
        <StatCard label="Orders" icon="receipt" loading={busy} value={o?.orders ?? '—'} sub={o ? `Avg. order ${money(o.averageOrderCents)}` : 'No data'} />
        <StatCard
          label="Customers"
          icon="users"
          tone="ok"
          loading={busy}
          value={u?.customers ?? '—'}
          sub={u ? `+${u.newLast7Days} in the last 7 days` : data?.users.error ? 'Auth service unavailable' : ''}
        />
        <StatCard
          label="Catalogue"
          icon="package"
          tone="warn"
          loading={busy}
          value={p?.summary.total ?? '—'}
          sub={p ? `${p.summary.outOfStock} out of stock · ${p.summary.discounted} on sale` : data?.products.error ? 'Product service unavailable' : ''}
        />
      </div>

      <div className="grid grid--2" style={{ marginTop: 18 }}>
        <div className="stack">
          <section className="card">
            <div className="card__head">
              <div>
                <h2>Revenue</h2>
                <p>Paid, processing, shipped and delivered orders per day</p>
              </div>
            </div>
            <div className="card__body">{busy ? <Skeleton h={220} /> : o ? <RevenueChart series={o.series} /> : <p className="muted">No order data.</p>}</div>
          </section>
          <section className="card">
            <div className="card__head">
              <h2>Recent orders</h2>
              <Link href="/orders" className="btn btn--ghost btn--sm">
                View all <Icon name="arrow-right" size={14} />
              </Link>
            </div>
            <div className="list">
              {busy &&
                Array.from({ length: 4 }, (_, i) => (
                  <div className="list__row" key={i}>
                    <div className="list__grow">
                      <Skeleton w="40%" />
                      <Skeleton w="25%" h={11} style={{ marginTop: 6 }} />
                    </div>
                  </div>
                ))}
              {o && o.recent.length === 0 && <p className="card__body muted">No orders yet.</p>}
              {o?.recent.map((r) => (
                <Link className="list__row" href={`/orders/${r.id}`} key={r.id}>
                  <span className="avatar">{(r.customerName || r.customerEmail || '?')[0]?.toUpperCase()}</span>
                  <div className="list__grow">
                    <b>{r.customerName || r.customerEmail || 'Customer'}</b>
                    <span>
                      #{r.id.slice(0, 8).toUpperCase()} · {relativeTime(r.createdAt)}
                    </span>
                  </div>
                  <OrderBadge status={r.status} />
                  <strong className="num" style={{ minWidth: 80, textAlign: 'right' }}>
                    {money(r.totalCents)}
                  </strong>
                </Link>
              ))}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card__head">
              <h2>Orders by status</h2>
            </div>
            <div className="card__body status-bars">
              {busy && <Skeleton h={160} />}
              {o &&
                ORDER_STATUSES.filter((s) => s !== 'PENDING').map((s) => (
                  <div className="status-bar" key={s}>
                    <span>{ORDER_STATUS_LABEL[s]}</span>
                    <div className="status-bar__track">
                      <div className="status-bar__fill" style={{ width: `${((o.byStatus[s] ?? 0) / maxStatus) * 100}%` }} />
                    </div>
                    <span className="num" style={{ textAlign: 'right' }}>
                      {o.byStatus[s] ?? 0}
                    </span>
                  </div>
                ))}
            </div>
          </section>
          <section className="card">
            <div className="card__head">
              <h2>Needs restocking</h2>
              <Link href="/products" className="btn btn--ghost btn--sm">
                Catalogue
              </Link>
            </div>
            <div className="list">
              {busy && <div className="card__body"><Skeleton h={100} /></div>}
              {data?.products.error && <div className="card__body"><SectionError what="Catalogue" code={data.products.error} /></div>}
              {p && lowStock.length === 0 && <p className="card__body muted">Every product is well stocked.</p>}
              {lowStock.map((x) => {
                const lvl = stockLevel(x.stock, x.status);
                return (
                  <Link className="list__row" href={`/products?edit=${x.id}`} key={x.id}>
                    <Thumb product={x} />
                    <div className="list__grow">
                      <b>{x.name}</b>
                      <span>{x.sku}</span>
                    </div>
                    <span className={`badge badge--${lvl.tone}`}>{lvl.label}</span>
                  </Link>
                );
              })}
            </div>
          </section>
          <section className="card">
            <div className="card__head">
              <h2>Platform</h2>
              <Link href="/system" className="btn btn--ghost btn--sm">
                Details
              </Link>
            </div>
            <div className="card__body health">
              {busy && <Skeleton h={90} style={{ gridColumn: 'span 2' }} />}
              {data &&
                Object.entries(data.health.services).map(([name, s]) => (
                  <div className="health__item" key={name}>
                    <span>{name}</span>
                    <span className={`health__dot${s.status === 'up' ? '' : ' health__dot--down'}`} title={s.status} />
                  </div>
                ))}
            </div>
            {data && (
              <div className="card__body" style={{ paddingTop: 0 }}>
                {data.email.data?.provider === 'ses' && data.email.data.sender ? (
                  <Alert tone="ok">
                    Customer e-mail is live via Amazon SES from <b>{data.email.data.sender}</b>
                    {data.email.data.sandbox ? ' (sandbox: recipients must be verified).' : '.'}
                  </Alert>
                ) : (
                  <Alert tone="warn">
                    Customer e-mail is not sending yet. <Link href="/email" style={{ textDecoration: 'underline' }}>Verify a sender address</Link>.
                  </Alert>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
