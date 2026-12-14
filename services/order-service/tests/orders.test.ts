import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, type CartSnapshot, type Downstream, type Order, type OrderRepository } from '../src/app';

const INTERNAL = 'internal-test-token';

function memoryOrders(): OrderRepository & { orders: Order[] } {
  const orders: Order[] = [];
  const update = (id: string, patch: Partial<Order>) => {
    const o = orders.find((x) => x.id === id)!;
    Object.assign(o, patch);
    return { ...o };
  };
  return {
    orders,
    async createPending({ id, userId, totalCents, items }) {
      const o: Order = { id, userId, totalCents, items, status: 'PENDING', paymentId: null, failureReason: null, createdAt: new Date() };
      orders.push(o);
      return { ...o };
    },
    markPaid: async (id, paymentId) => update(id, { status: 'PAID', paymentId }),
    markFailed: async (id, reason) => update(id, { status: 'PAYMENT_FAILED', failureReason: reason }),
    listByUser: async (userId) => orders.filter((o) => o.userId === userId),
    findById: async (id) => orders.find((o) => o.id === id) ?? null,
    ping: async () => undefined,
  };
}

function setup(cart: CartSnapshot, decision: 'approved' | 'declined' = 'approved') {
  const calls = { cleared: 0, notified: 0, charged: 0 };
  const downstream: Downstream = {
    getCart: async () => cart,
    clearCart: async () => {
      calls.cleared++;
    },
    charge: async ({ amountCents }) => {
      calls.charged = amountCents;
      return decision === 'approved' ? { id: 'pay_1', status: 'approved' } : { id: 'pay_2', status: 'declined', reason: 'insufficient_funds' };
    },
    notify: async () => {
      calls.notified++;
    },
  };
  const orders = memoryOrders();
  const app = createApp({ orders, downstream, internalToken: INTERNAL });
  const userId = randomUUID();
  const as = <T extends request.Test>(t: T, uid = userId) =>
    t.set('x-internal-token', INTERNAL).set('x-user-id', uid).set('x-user-email', 'u@example.com');
  return { app, orders, calls, as, userId };
}

const card = { number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123', name: 'Test User' };
const twoItems: CartSnapshot = {
  items: [
    { productId: randomUUID(), name: 'A', unitPriceCents: 1000, quantity: 2 },
    { productId: randomUUID(), name: 'B', unitPriceCents: 250, quantity: 1 },
  ],
  totalCents: 2250,
};

describe('order-service', () => {
  it('places a paid order, clears the cart and notifies', async () => {
    const { app, calls, as } = setup(twoItems);
    const res = await as(request(app).post('/orders')).send({ card });
    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({ status: 'PAID', totalCents: 2250, paymentId: 'pay_1' });
    expect(calls.charged).toBe(2250);
    expect(calls.cleared).toBe(1);
    await new Promise((r) => setImmediate(r));
    expect(calls.notified).toBe(1);
  });

  it('records declined payments and keeps the cart', async () => {
    const { app, calls, as } = setup(twoItems, 'declined');
    const res = await as(request(app).post('/orders')).send({ card });
    expect(res.status).toBe(402);
    expect(res.body.order.status).toBe('PAYMENT_FAILED');
    expect(res.body.reason).toBe('insufficient_funds');
    expect(calls.cleared).toBe(0);
  });

  it('refuses an empty cart and invalid card data', async () => {
    const empty = setup({ items: [], totalCents: 0 });
    expect((await empty.as(request(empty.app).post('/orders')).send({ card })).status).toBe(400);

    const { app, as } = setup(twoItems);
    const bad = await as(request(app).post('/orders')).send({ card: { ...card, expiry: '2030-12' } });
    expect(bad.status).toBe(400);
  });

  it('lists only the caller’s orders and hides other users’ orders', async () => {
    const { app, as } = setup(twoItems);
    const placed = await as(request(app).post('/orders')).send({ card });
    const id = placed.body.order.id;

    expect((await as(request(app).get('/orders'))).body.items).toHaveLength(1);
    expect((await as(request(app).get(`/orders/${id}`))).status).toBe(200);

    const stranger = randomUUID();
    expect((await as(request(app).get(`/orders/${id}`), stranger)).status).toBe(404);
    expect((await as(request(app).get('/orders'), stranger)).body.items).toHaveLength(0);
    expect((await as(request(app).get('/orders/not-a-uuid'))).status).toBe(404);
  });

  it('requires gateway authentication', async () => {
    const { app } = setup(twoItems);
    expect((await request(app).get('/orders')).status).toBe(401);
  });
});
