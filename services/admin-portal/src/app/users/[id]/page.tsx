'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { OrderBadge } from '@/components/StatusBadge';
import { useSession } from '@/components/Shell';
import { Badge, Button, codeOf, EmptyState, ErrorState, Modal, Skeleton, StatCard, useLoad, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { dateOnly, dateTime, errorMessage, money, shortId } from '@/lib/format';
import type { Role } from '@/lib/types';

export default function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const session = useSession();
  const toast = useToast();
  const user = useLoad(() => api.user(id), [id]);
  const orders = useLoad(() => api.orders({ userId: id, pageSize: 50 }), [id]);
  const [confirm, setConfirm] = useState<Role | null>(null);
  const [busy, setBusy] = useState(false);

  if (user.error && !user.data) {
    return (
      <>
        <Link className="back" href="/users">
          <Icon name="arrow-left" size={14} /> All customers
        </Link>
        <div className="card">
          <ErrorState error={user.error} onRetry={user.reload} title="Could not load this customer" />
        </div>
      </>
    );
  }
  if (!user.data) {
    return (
      <div className="stack" aria-busy="true">
        <Skeleton w={260} h={28} />
        <div className="grid grid--stats">
          {[0, 1, 2, 3].map((i) => (
            <div className="card card__body" key={i}>
              <Skeleton h={60} />
            </div>
          ))}
        </div>
        <div className="card card__body">
          <Skeleton h={200} />
        </div>
      </div>
    );
  }

  const { user: u, addresses } = user.data;
  const list = orders.data?.items ?? [];
  const spent = list.filter((o) => ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(o.status)).reduce((n, o) => n + o.totalCents, 0);
  const isSelf = session?.admin.id === u.id;

  const changeRole = async (role: Role) => {
    setBusy(true);
    try {
      const res = await api.setRole(u.id, role);
      user.setData({ user: res.user, addresses });
      toast('ok', role === 'ADMIN' ? `${u.name} can now sign in to the admin console.` : `${u.name} no longer has admin access.`);
      setConfirm(null);
    } catch (err) {
      toast('bad', errorMessage(codeOf(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Link className="back" href="/users">
        <Icon name="arrow-left" size={14} /> All customers
      </Link>
      <div className="page-head">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <span className="avatar" style={{ width: 52, height: 52, fontSize: 18 }}>
            {(u.name || u.email)[0]?.toUpperCase()}
          </span>
          <div>
            <h1 style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              {u.name} {u.role === 'ADMIN' ? <Badge tone="warn">Admin</Badge> : <Badge tone="brand">Customer</Badge>}
            </h1>
            <p>
              {u.email} · joined {dateOnly(u.createdAt)}
            </p>
          </div>
        </div>
        <div className="page-head__actions">
          {u.role === 'CUSTOMER' ? (
            <Button variant="ghost" icon="shield-check" onClick={() => setConfirm('ADMIN')}>
              Make admin
            </Button>
          ) : (
            <Button variant="danger" icon="lock" disabled={isSelf} title={isSelf ? 'You cannot remove your own admin role' : undefined} onClick={() => setConfirm('CUSTOMER')}>
              Remove admin
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid--stats" style={{ marginBottom: 18 }}>
        <StatCard label="Orders" icon="receipt" loading={orders.loading && !orders.data} value={orders.data?.total ?? '—'} />
        <StatCard label="Lifetime spend" icon="card" tone="accent" loading={orders.loading && !orders.data} value={orders.data ? money(spent) : '—'} />
        <StatCard label="Saved addresses" icon="pin" tone="ok" value={addresses.length} />
        <StatCard label="Phone" icon="phone" tone="warn" value={<span style={{ fontSize: 18 }}>{u.phone ?? 'Not set'}</span>} />
      </div>

      <div className="grid grid--2">
        <section className="card">
          <div className="card__head">
            <h2>Orders</h2>
          </div>
          {orders.error && !orders.data ? (
            <ErrorState error={orders.error} onRetry={orders.reload} />
          ) : !orders.data ? (
            <div className="card__body">
              <Skeleton h={140} />
            </div>
          ) : list.length === 0 ? (
            <EmptyState icon="receipt" title="No orders yet" />
          ) : (
            <div className="list">
              {list.map((o) => (
                <Link className="list__row" href={`/orders/${o.id}`} key={o.id}>
                  <div className="list__grow">
                    <b className="mono">#{shortId(o.id)}</b>
                    <span>
                      {dateTime(o.createdAt)} · {o.items.reduce((n, i) => n + i.quantity, 0)} items
                    </span>
                  </div>
                  <OrderBadge status={o.status} />
                  <strong className="num" style={{ minWidth: 80, textAlign: 'right' }}>
                    {money(o.totalCents)}
                  </strong>
                </Link>
              ))}
            </div>
          )}
        </section>
        <section className="card">
          <div className="card__head">
            <h2>Address book</h2>
          </div>
          {addresses.length === 0 ? (
            <EmptyState icon="pin" title="No saved addresses" />
          ) : (
            <div className="list">
              {addresses.map((a) => (
                <div className="list__row" key={a.id} style={{ alignItems: 'flex-start' }}>
                  <Icon name="pin" size={18} style={{ marginTop: 3, color: 'var(--brand-500)' }} />
                  <address className="address list__grow">
                    <b>
                      {a.label} {a.isDefault && <Badge tone="ok">Default</Badge>}
                    </b>
                    {a.fullName} · {a.phone}
                    <br />
                    {a.line1}
                    {a.line2 ? `, ${a.line2}` : ''}
                    <br />
                    {a.city}, {a.state} {a.postalCode}, {a.country}
                  </address>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      {confirm && (
        <Modal
          size="sm"
          title={confirm === 'ADMIN' ? 'Grant admin access?' : 'Remove admin access?'}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy}>
                Cancel
              </Button>
              <Button variant={confirm === 'ADMIN' ? 'primary' : 'danger'} busy={busy} onClick={() => changeRole(confirm)}>
                {confirm === 'ADMIN' ? 'Grant access' : 'Remove access'}
              </Button>
            </>
          }
        >
          <p className="muted">
            {confirm === 'ADMIN'
              ? `${u.name} will be able to sign in here and manage orders, products and customers. Takes effect at their next sign-in.`
              : `${u.name} will lose access to this console at their next sign-in.`}
          </p>
        </Modal>
      )}
    </>
  );
}
