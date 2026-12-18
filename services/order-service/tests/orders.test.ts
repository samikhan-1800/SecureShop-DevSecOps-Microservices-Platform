import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, type CartSnapshot, type Downstream, type NewOrder, type Order, type OrderRepository } from '../src/app';
import {
  canTransition,
  cardBrand,
  computeStats,
  notificationOrder,
  receiptNumber,
  shortId,
  type OrderStatus,
} from '../src/domain';
import { buildReceipt } from '../src/receipt';

const INTERNAL = 'internal-test-token';

function memoryOrders(): OrderRepository & { orders: Order[] } {
  const orders: Order[] = [];
  const update = (id: string, patch: Partial<Order>, event: { status: OrderStatus; note: string | null; actor: string }) => {
    const o = orders.find((x) => x.id === id)!;
    Object.assign(o, patch, { updatedAt: new Date() });
    o.events.push({ ...event, createdAt: new Date() });
    return structuredClone(o);
  };
  return {
    orders,
    async createPending(input: NewOrder) {
      const o: Order = {
        ...input,
        status: 'PENDING',
        paymentId: null,
        paymentLast4: null,
        paymentBrand: null,
        failureReason: null,
        trackingNumber: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        events: [{ status: 'PENDING', note: 'Order placed', actor: 'customer', createdAt: new Date() }],
      };
      orders.push(o);
      return structuredClone(o);
    },
    markPaid: async (id, p) =>
      update(id, { status: 'PAID', paymentId: p.paymentId, paymentLast4: p.last4, paymentBrand: p.brand }, { status: 'PAID', note: null, actor: 'system' }),
    markFailed: async (id, reason) =>
      update(id, { status: 'PAYMENT_FAILED', failureReason: reason }, { status: 'PAYMENT_FAILED', note: reason, actor: 'system' }),
    setStatus: async (id, c) =>
      update(
        id,
        { status: c.status, ...(c.trackingNumber !== undefined ? { trackingNumber: c.trackingNumber } : {}) },
        { status: c.status, note: c.note, actor: c.actor },
      ),
    listByUser: async (userId) => orders.filter((o) => o.userId === userId),
    findById: async (id) => {
      const o = orders.find((x) => x.id === id);
      return o ? structuredClone(o) : null;
    },
    async search({ status, q, userId, skip, take }) {
      const all = orders
        .filter((o) => !status || o.status === status)
        .filter((o) => !userId || o.userId === userId)
        .filter((o) => !q || `${o.customerEmail} ${o.customerName} ${o.id}`.toLowerCase().includes(q.toLowerCase()));
      return { items: all.slice(skip, skip + take), total: all.length };
    },
    since: async (since) => orders.filter((o) => o.createdAt >= since),
    ping: async () => undefined,
  };
}

interface Calls {
  cleared: number;
  charged: number;
  reserved: { productId: string; quantity: number }[];
  notified: { type: string; status: string; note?: string | null }[];
}

function setup(cart: CartSnapshot, decision: 'approved' | 'declined' = 'approved', failing: Partial<Record<keyof Downstream, boolean>> = {}) {
  const calls: Calls = { cleared: 0, charged: 0, reserved: [], notified: [] };
  const boom = async () => {
    throw new Error('downstream down');
  };
  const downstream: Downstream = {
    getCart: async () => cart,
    clearCart: failing.clearCart
      ? boom
      : async () => {
          calls.cleared++;
        },
    charge: async ({ amountCents }) => {
      calls.charged = amountCents;
      return decision === 'approved'
        ? { id: 'pay_1', status: 'approved', last4: '4242' }
        : { id: 'pay_2', status: 'declined', reason: 'insufficient_funds' };
    },
    reserveStock: failing.reserveStock
      ? boom
      : async (items) => {
          calls.reserved.push(...items);
        },
    notify: failing.notify
      ? boom
      : async (type, order, _req, note) => {
          calls.notified.push({ type, status: order.status, note });
        },
  };
  const orders = memoryOrders();
  const app = createApp({ orders, downstream, internalToken: INTERNAL });
  const userId = randomUUID();
  const as = <T extends request.Test>(t: T, uid = userId) =>
    t.set('x-internal-token', INTERNAL).set('x-user-id', uid).set('x-user-email', 'u@example.com').set('x-user-name', 'Una User');
  const admin = <T extends request.Test>(t: T) =>
    t.set('x-internal-token', INTERNAL).set('x-user-id', randomUUID()).set('x-user-email', 'boss@example.com').set('x-user-role', 'ADMIN');
  return { app, orders, calls, as, admin, userId };
}

const card = { number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123', name: 'Test User' };
const shippingAddress = {
  fullName: 'Una User',
  phone: '+1 555 0100',
  line1: '1 Main Street',
  line2: '',
  city: 'Springfield',
  state: 'IL',
  postalCode: '62701',
  country: 'United States',
};
const twoItems: CartSnapshot = {
  items: [
    { productId: randomUUID(), sku: 'A-1', name: 'A', unitPriceCents: 750, originalUnitPriceCents: 1000, discountPercent: 25, quantity: 2, available: true },
    { productId: randomUUID(), name: 'B', unitPriceCents: 250, quantity: 1 },
  ],
  totalCents: 1750,
};
const flush = () => new Promise((r) => setImmediate(r));

async function paidOrder(s: ReturnType<typeof setup>) {
  const res = await s.as(request(s.app).post('/orders')).send({ card, shippingAddress });
  return res.body.order as Order;
}

describe('order-service: checkout', () => {
  it('decodes the URI-encoded display name sent by the gateway', async () => {
    const s = setup(twoItems);
    const enc = await s.as(request(s.app).post('/orders')).set('x-user-name', encodeURIComponent('Zoë Ñandú')).send({ card, shippingAddress });
    expect(enc.body.order.customerName).toBe('Zoë Ñandú');
    const s2 = setup(twoItems);
    const bad = await s2.as(request(s2.app).post('/orders')).set('x-user-name', '%E0%A4%A').send({ card, shippingAddress });
    expect(bad.body.order.customerName).toBe('%E0%A4%A');
  });

  it('places a paid order with address, discounts and payment details', async () => {
    const { app, calls, as } = setup(twoItems);
    const res = await as(request(app).post('/orders')).send({ card, shippingAddress });
    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({
      status: 'PAID',
      totalCents: 1750,
      subtotalCents: 2250,
      discountCents: 500,
      paymentId: 'pay_1',
      paymentLast4: '4242',
      paymentBrand: 'Visa',
      customerEmail: 'u@example.com',
      customerName: 'Una User',
      shippingAddress: { city: 'Springfield', line2: null },
    });
    expect(res.body.order.items[0]).toMatchObject({ sku: 'A-1', originalUnitPriceCents: 1000, discountPercent: 25 });
    expect(res.body.order.events.map((e: { status: string }) => e.status)).toEqual(['PENDING', 'PAID']);
    expect(calls.charged).toBe(1750);
    expect(calls.cleared).toBe(1);
    expect(calls.reserved).toHaveLength(2);
    await flush();
    expect(calls.notified).toEqual([{ type: 'order_confirmation', status: 'PAID', note: undefined }]);
  });

  it('still accepts the previous checkout payload (no address)', async () => {
    const { app, as } = setup(twoItems);
    const res = await as(request(app).post('/orders')).send({ card });
    expect(res.status).toBe(201);
    expect(res.body.order.shippingAddress).toBeNull();
  });

  it('records declined payments and keeps the cart', async () => {
    const { app, calls, as } = setup(twoItems, 'declined');
    const res = await as(request(app).post('/orders')).send({ card, shippingAddress });
    expect(res.status).toBe(402);
    expect(res.body.order.status).toBe('PAYMENT_FAILED');
    expect(res.body.reason).toBe('insufficient_funds');
    expect(calls.cleared).toBe(0);
    expect(calls.reserved).toHaveLength(0);
  });

  it('never fails a paid order because of stock, cart or e-mail problems', async () => {
    const { app, as } = setup(twoItems, 'approved', { reserveStock: true, clearCart: true, notify: true });
    const res = await as(request(app).post('/orders')).send({ card, shippingAddress });
    expect(res.status).toBe(201);
    await flush();
  });

  it('refuses unavailable items, an empty cart and invalid input', async () => {
    const sold = setup({ items: [{ ...twoItems.items[0], available: false }], totalCents: 1 });
    const res = await sold.as(request(sold.app).post('/orders')).send({ card, shippingAddress });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'items_unavailable', details: [{ name: 'A' }] });

    const empty = setup({ items: [], totalCents: 0 });
    expect((await empty.as(request(empty.app).post('/orders')).send({ card })).status).toBe(400);

    const { app, as } = setup(twoItems);
    expect((await as(request(app).post('/orders')).send({ card: { ...card, expiry: '2030-12' } })).status).toBe(400);
    expect((await as(request(app).post('/orders')).send({ card, shippingAddress: { ...shippingAddress, phone: 'x' } })).status).toBe(400);
  });
});

describe('order-service: customer views', () => {
  it('lists only the caller’s orders and hides other users’ orders', async () => {
    const s = setup(twoItems);
    const { id } = await paidOrder(s);
    expect((await s.as(request(s.app).get('/orders'))).body.items).toHaveLength(1);
    expect((await s.as(request(s.app).get(`/orders/${id}`))).status).toBe(200);

    const stranger = randomUUID();
    expect((await s.as(request(s.app).get(`/orders/${id}`), stranger)).status).toBe(404);
    expect((await s.as(request(s.app).get('/orders'), stranger)).body.items).toHaveLength(0);
    expect((await s.as(request(s.app).get('/orders/not-a-uuid'))).status).toBe(404);
    expect((await s.as(request(s.app).get(`/orders/${id}/receipt`), stranger)).status).toBe(404);
  });

  it('serves a PDF receipt inline or as a download', async () => {
    const s = setup(twoItems);
    const order = await paidOrder(s);
    const inline = await s.as(request(s.app).get(`/orders/${order.id}/receipt`)).buffer(true);
    expect(inline.status).toBe(200);
    expect(inline.headers['content-type']).toBe('application/pdf');
    expect(inline.headers['content-disposition']).toMatch(/^inline; filename="SS-\d{8}-[0-9A-F]{8}\.pdf"$/);
    expect((inline.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const download = await s.as(request(s.app).get(`/orders/${order.id}/receipt?download=1`));
    expect(download.headers['content-disposition']).toMatch(/^attachment;/);
  });

  it('has no receipt for an order that was never paid', async () => {
    const s = setup(twoItems, 'declined');
    const res = await s.as(request(s.app).post('/orders')).send({ card });
    const receipt = await s.as(request(s.app).get(`/orders/${res.body.order.id}/receipt`));
    expect(receipt.status).toBe(409);
  });

  it('lets customers cancel before shipping and notifies them', async () => {
    const s = setup(twoItems);
    const order = await paidOrder(s);
    const res = await s.as(request(s.app).post(`/orders/${order.id}/cancel`));
    expect(res.body.order.status).toBe('CANCELLED');
    await flush();
    expect(s.calls.notified.at(-1)).toMatchObject({ type: 'order_status', status: 'CANCELLED' });
    expect((await s.as(request(s.app).post(`/orders/${order.id}/cancel`))).body.error).toBe('order_not_cancellable');
  });

  it('requires gateway authentication', async () => {
    const { app } = setup(twoItems);
    expect((await request(app).get('/orders')).status).toBe(401);
  });
});

describe('order-service: admin', () => {
  it('is admin-only', async () => {
    const s = setup(twoItems);
    expect((await s.as(request(s.app).get('/admin/orders'))).status).toBe(403);
    expect((await request(s.app).get('/admin/stats')).status).toBe(401);
  });

  it('searches orders and shows the allowed next statuses', async () => {
    const s = setup(twoItems);
    const order = await paidOrder(s);
    const list = await s.admin(request(s.app).get('/admin/orders?status=PAID&q=example'));
    expect(list.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect((await s.admin(request(s.app).get('/admin/orders?status=SHIPPED'))).body.total).toBe(0);
    expect((await s.admin(request(s.app).get('/admin/orders?status=NOPE'))).status).toBe(400);

    const detail = await s.admin(request(s.app).get(`/admin/orders/${order.id}`));
    expect(detail.body.nextStatuses).toEqual(['PROCESSING', 'SHIPPED', 'CANCELLED', 'REFUNDED']);
    expect((await s.admin(request(s.app).get(`/admin/orders/${randomUUID()}`))).status).toBe(404);
    const pdf = await s.admin(request(s.app).get(`/admin/orders/${order.id}/receipt`));
    expect(pdf.headers['content-disposition']).toMatch(/^inline;/);
    const dl = await s.admin(request(s.app).get(`/admin/orders/${order.id}/receipt?download=1`));
    expect(dl.headers['content-disposition']).toMatch(/^attachment;/);
  });

  it('moves orders through fulfilment and e-mails the customer each time', async () => {
    const s = setup(twoItems);
    const order = await paidOrder(s);
    const ship = await s
      .admin(request(s.app).patch(`/admin/orders/${order.id}/status`))
      .send({ status: 'SHIPPED', trackingNumber: '1Z999AA10123456784', note: 'Left the warehouse' });
    expect(ship.body.order).toMatchObject({ status: 'SHIPPED', trackingNumber: '1Z999AA10123456784' });
    expect(ship.body.order.events.at(-1)).toMatchObject({ status: 'SHIPPED', actor: 'admin:boss@example.com', note: 'Left the warehouse' });
    expect(ship.body.nextStatuses).toEqual(['DELIVERED', 'REFUNDED']);

    const bad = await s.admin(request(s.app).patch(`/admin/orders/${order.id}/status`)).send({ status: 'PROCESSING' });
    expect(bad.status).toBe(409);
    expect(bad.body).toMatchObject({ error: 'invalid_transition', details: { from: 'SHIPPED', to: 'PROCESSING' } });

    await s.admin(request(s.app).patch(`/admin/orders/${order.id}/status`)).send({ status: 'DELIVERED' });
    await flush();
    expect(s.calls.notified.map((n) => n.status)).toEqual(['PAID', 'SHIPPED', 'DELIVERED']);
    expect(s.calls.notified[1].note).toBe('Left the warehouse');

    // The customer sees the same timeline.
    const mine = await s.as(request(s.app).get(`/orders/${order.id}`));
    expect(mine.body.order.events.map((e: { status: string }) => e.status)).toEqual(['PENDING', 'PAID', 'SHIPPED', 'DELIVERED']);
  });

  it('serves dashboard statistics', async () => {
    const s = setup(twoItems);
    await paidOrder(s);
    await paidOrder(s);
    const res = await s.admin(request(s.app).get('/admin/stats'));
    expect(res.body).toMatchObject({ windowDays: 30, revenueCents: 3500, orders: 2, paidOrders: 2, averageOrderCents: 1750, itemsSold: 6 });
    expect(res.body.series).toHaveLength(14);
    expect(res.body.topProducts[0].name).toBe('A');
    expect(res.body.recent).toHaveLength(2);
  });
});

describe('order-service: domain', () => {
  const base = (over: Partial<Order>): Order => ({
    id: '0b8e4f1a-6c2d-4e9b-8f3a-000000000001',
    userId: randomUUID(),
    status: 'PAID',
    totalCents: 1000,
    subtotalCents: 1000,
    discountCents: 0,
    shippingCents: 0,
    paymentId: 'pay',
    paymentLast4: '4242',
    paymentBrand: 'Visa',
    failureReason: null,
    customerEmail: 'a@b.co',
    customerName: 'A',
    shippingAddress: null,
    trackingNumber: null,
    createdAt: new Date('2026-12-19T10:00:00Z'),
    updatedAt: new Date('2026-12-19T10:00:00Z'),
    items: [{ productId: 'p1', sku: 'S', name: 'Lamp', unitPriceCents: 500, originalUnitPriceCents: 500, discountPercent: 0, quantity: 2 }],
    events: [],
    ...over,
  });

  it('enforces the fulfilment state machine', () => {
    expect(canTransition('PAID', 'SHIPPED')).toBe(true);
    expect(canTransition('DELIVERED', 'PAID')).toBe(false);
    expect(canTransition('CANCELLED', 'REFUNDED')).toBe(false);
  });

  it('formats receipt numbers, ids and card brands', () => {
    expect(receiptNumber(base({}))).toBe('SS-20261219-0B8E4F1A');
    expect(shortId('abcdef12-xxxx')).toBe('ABCDEF12');
    expect(cardBrand('5555 5555 5555 4444')).toBe('Mastercard');
    expect(cardBrand('3782 822463 10005')).toBe('Amex');
    expect(cardBrand('6011')).toBe('Card');
  });

  it('computes revenue only from paid-like orders inside the window', () => {
    const now = new Date('2026-12-19T12:00:00Z');
    const stats = computeStats(
      [
        base({ status: 'DELIVERED' }),
        base({ id: 'x2', status: 'PAYMENT_FAILED' }),
        base({ id: 'x3', status: 'PAID', createdAt: new Date('2026-10-01T00:00:00Z') }),
      ],
      now,
    );
    expect(stats).toMatchObject({ revenueCents: 1000, orders: 2, paidOrders: 1, itemsSold: 2 });
    expect(stats.byStatus.PAYMENT_FAILED).toBe(1);
    expect(stats.series.at(-1)).toEqual({ date: '2026-12-19', orders: 1, revenueCents: 1000 });
    expect(computeStats([], now).averageOrderCents).toBe(0);
  });

  it('builds the notification payload and a multi-page receipt', async () => {
    const order = base({
      discountCents: 200,
      shippingCents: 499,
      trackingNumber: 'TRACK1',
      shippingAddress: { fullName: 'A', phone: '1', line1: 'L1', line2: 'L2', city: 'C', state: 'S', postalCode: 'P', country: 'X' },
      items: Array.from({ length: 30 }, (_, i) => ({
        productId: `p${i}`,
        sku: `S-${i}`,
        name: `Item ${i}`,
        unitPriceCents: 100,
        originalUnitPriceCents: 125,
        discountPercent: i % 2 ? 20 : 0,
        quantity: 1,
      })),
    });
    expect(notificationOrder(order)).toMatchObject({ receiptNumber: 'SS-20261219-0B8E4F1A', statusLabel: 'Confirmed', trackingNumber: 'TRACK1' });
    const pdf = await buildReceipt(order);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(3000);
    const bare = await buildReceipt(base({ paymentLast4: null, customerName: '', customerEmail: '' }));
    expect(bare.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
