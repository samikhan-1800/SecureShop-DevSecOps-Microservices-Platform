'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { OrderBadge } from '@/components/StatusBadge';
import { Thumb } from '@/components/Thumb';
import { Alert, Button, codeOf, ErrorState, Modal, Skeleton, useLoad, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime, errorMessage, money, ORDER_STATUS_LABEL, receiptNumber, shortId, STATUS_EMAIL_HINT } from '@/lib/format';
import type { Order, OrderStatus } from '@/lib/types';

function StatusDialog({ order, next, onClose, onDone }: { order: Order; next: OrderStatus[]; onClose: () => void; onDone: (o: Order, n: OrderStatus[]) => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<OrderStatus>(next[0]);
  const [note, setNote] = useState('');
  const [tracking, setTracking] = useState(order.trackingNumber ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.setOrderStatus(order.id, {
        status,
        note: note.trim() || undefined,
        trackingNumber: status === 'SHIPPED' && tracking.trim() ? tracking.trim() : undefined,
      });
      toast('ok', `Order marked ${ORDER_STATUS_LABEL[status].toLowerCase()}. The customer has been notified.`);
      onDone(res.order, res.nextStatuses ?? []);
    } catch (err) {
      setError(errorMessage(codeOf(err)));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Update order status"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button busy={busy} onClick={submit} data-testid="admin-status-save" variant={status === 'CANCELLED' || status === 'REFUNDED' ? 'danger' : 'primary'}>
            Mark as {ORDER_STATUS_LABEL[status]}
          </Button>
        </>
      }
    >
      {error && <Alert tone="bad">{error}</Alert>}
      <div className="field">
        <label htmlFor="status">New status</label>
        <select id="status" className="select input" value={status} onChange={(e) => setStatus(e.target.value as OrderStatus)} data-testid="admin-status-select">
          {next.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        {STATUS_EMAIL_HINT[status] && (
          <span className="field__hint">
            <Icon name="mail" size={12} style={{ display: 'inline', verticalAlign: '-2px' }} /> {STATUS_EMAIL_HINT[status]}
          </span>
        )}
      </div>
      {status === 'SHIPPED' && (
        <div className="field">
          <label htmlFor="tracking">Tracking number</label>
          <input id="tracking" className="input" maxLength={64} placeholder="e.g. 1Z999AA10123456784" value={tracking} onChange={(e) => setTracking(e.target.value)} />
        </div>
      )}
      <div className="field">
        <label htmlFor="note">Note to the customer (optional)</label>
        <textarea id="note" className="textarea" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Included in the e-mail and the order timeline" />
      </div>
    </Modal>
  );
}

export default function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload, setData } = useLoad(() => api.order(id), [id]);
  const [dialog, setDialog] = useState(false);

  if (error && !data) {
    return (
      <>
        <Link className="back" href="/orders">
          <Icon name="arrow-left" size={14} /> All orders
        </Link>
        <div className="card">
          <ErrorState error={error} onRetry={reload} title="Could not load this order" />
        </div>
      </>
    );
  }

  if (loading && !data) {
    return (
      <div className="stack" aria-busy="true">
        <Skeleton w={220} h={28} />
        <div className="grid grid--2">
          <div className="card card__body">
            <Skeleton h={220} />
          </div>
          <div className="card card__body">
            <Skeleton h={220} />
          </div>
        </div>
      </div>
    );
  }
  if (!data) return null;
  const { order, nextStatuses } = data;
  const a = order.shippingAddress;

  return (
    <>
      <Link className="back" href="/orders">
        <Icon name="arrow-left" size={14} /> All orders
      </Link>
      <div className="page-head">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            Order #{shortId(order.id)} <OrderBadge status={order.status} />
          </h1>
          <p>
            Placed {dateTime(order.createdAt)} · receipt {receiptNumber(order)}
          </p>
        </div>
        <div className="page-head__actions">
          {order.paymentId && (
            <>
              <a className="btn btn--ghost" href={api.receiptUrl(order.id)} target="_blank" rel="noreferrer">
                <Icon name="eye" size={16} /> View receipt
              </a>
              <a className="btn btn--ghost" href={api.receiptUrl(order.id, true)}>
                <Icon name="download" size={16} /> PDF
              </a>
            </>
          )}
          <Button icon="refresh" disabled={nextStatuses.length === 0} onClick={() => setDialog(true)} data-testid="admin-change-status">
            {nextStatuses.length ? 'Change status' : 'Final status'}
          </Button>
        </div>
      </div>

      <div className="grid grid--2">
        <div className="stack">
          <section className="card">
            <div className="card__head">
              <h2>Items</h2>
              <span className="muted">{order.items.reduce((n, i) => n + i.quantity, 0)} units</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th className="right">Unit price</th>
                    <th className="right">Qty</th>
                    <th className="right">Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((i) => (
                    <tr key={i.productId}>
                      <td>
                        <div className="prod-cell">
                          <Thumb product={i} />
                          <div>
                            <div className="cell-main">{i.name}</div>
                            <div className="cell-sub mono">{i.sku || i.productId.slice(0, 8)}</div>
                          </div>
                        </div>
                      </td>
                      <td className="right num">
                        {i.discountPercent > 0 && <span className="strike">{money(i.originalUnitPriceCents)}</span>}
                        {money(i.unitPriceCents)}
                        {i.discountPercent > 0 && (
                          <div>
                            <span className="chip">-{i.discountPercent}%</span>
                          </div>
                        )}
                      </td>
                      <td className="right num">{i.quantity}</td>
                      <td className="right num cell-main">{money(i.unitPriceCents * i.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card__body totals" style={{ borderTop: '1px solid var(--line)' }}>
              <div>
                <span>Subtotal</span>
                <span className="num">{money(order.subtotalCents)}</span>
              </div>
              {order.discountCents > 0 && (
                <div className="is-discount">
                  <span>Discounts</span>
                  <span className="num">-{money(order.discountCents)}</span>
                </div>
              )}
              <div>
                <span>Shipping</span>
                <span className="num">{order.shippingCents ? money(order.shippingCents) : 'Free'}</span>
              </div>
              <div className="is-total">
                <span>Total</span>
                <span className="num">{money(order.totalCents)}</span>
              </div>
            </div>
          </section>
          <section className="card">
            <div className="card__head">
              <h2>Timeline</h2>
            </div>
            <div className="card__body">
              <ol className="timeline">
                {[...order.events].reverse().map((e, idx) => (
                  <li key={`${e.status}-${e.createdAt}-${idx}`}>
                    <span className="timeline__dot">
                      <Icon name="check" size={12} />
                    </span>
                    <div>
                      <b>{ORDER_STATUS_LABEL[e.status]}</b>
                      <span>
                        {dateTime(e.createdAt)} · by {e.actor.replace(/^admin:/, 'admin ')}
                      </span>
                      {e.note && <q>{e.note}</q>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card__head">
              <h2>Customer</h2>
              <Link className="btn btn--ghost btn--sm" href={`/users/${order.userId}`}>
                Profile
              </Link>
            </div>
            <div className="card__body">
              <dl className="kv">
                <dt>Name</dt>
                <dd>{order.customerName || '—'}</dd>
                <dt>E-mail</dt>
                <dd>{order.customerEmail || '—'}</dd>
                <dt>Phone</dt>
                <dd>{a?.phone || '—'}</dd>
              </dl>
            </div>
          </section>
          <section className="card">
            <div className="card__head">
              <h2>Shipping address</h2>
              <Icon name="pin" size={18} />
            </div>
            <div className="card__body">
              {a ? (
                <address className="address">
                  <b>{a.fullName}</b>
                  <br />
                  {a.line1}
                  {a.line2 && (
                    <>
                      <br />
                      {a.line2}
                    </>
                  )}
                  <br />
                  {a.city}, {a.state} {a.postalCode}
                  <br />
                  {a.country}
                </address>
              ) : (
                <p className="muted">No address on this order (placed before addresses were required).</p>
              )}
            </div>
          </section>
          <section className="card">
            <div className="card__head">
              <h2>Payment & delivery</h2>
            </div>
            <div className="card__body">
              <dl className="kv">
                <dt>Payment</dt>
                <dd>{order.paymentLast4 ? `${order.paymentBrand ?? 'Card'} •••• ${order.paymentLast4}` : order.paymentId ? 'Card' : 'Not paid'}</dd>
                <dt>Payment ref.</dt>
                <dd className="mono">{order.paymentId ?? '—'}</dd>
                {order.failureReason && (
                  <>
                    <dt>Failure</dt>
                    <dd style={{ color: 'var(--bad-ink)' }}>{order.failureReason}</dd>
                  </>
                )}
                <dt>Tracking</dt>
                <dd className="mono">{order.trackingNumber ?? '—'}</dd>
                <dt>Last update</dt>
                <dd>{dateTime(order.updatedAt)}</dd>
              </dl>
            </div>
          </section>
        </div>
      </div>
      {dialog && (
        <StatusDialog
          order={order}
          next={nextStatuses}
          onClose={() => setDialog(false)}
          onDone={(o, n) => {
            setData({ order: o, nextStatuses: n });
            setDialog(false);
          }}
        />
      )}
    </>
  );
}
