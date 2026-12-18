import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, MAX_QTY, type CartStore, type CatalogProduct } from '../src/app';

const INTERNAL = 'internal-test-token';
const P1: CatalogProduct = {
  id: '0b8e4f1a-6c2d-4e9b-8f3a-000000000001',
  name: 'Halcyon',
  priceCents: 1000,
  accent: '#000',
  category: 'Audio',
  stock: 50,
};
const P2: CatalogProduct = { ...P1, id: '0b8e4f1a-6c2d-4e9b-8f3a-000000000002', name: 'Pebble', priceCents: 250 };
const SALE: CatalogProduct = {
  ...P1,
  id: '0b8e4f1a-6c2d-4e9b-8f3a-000000000003',
  name: 'Sale lamp',
  sku: 'WRK-LUM-01',
  priceCents: 2000,
  finalPriceCents: 1500,
  discountPercent: 25,
  available: true,
  stock: 3,
  imageUrl: '/api/products/x/image',
};
const GONE: CatalogProduct = { ...P1, id: '0b8e4f1a-6c2d-4e9b-8f3a-000000000004', name: 'Gone', available: false };

function memoryStore(): CartStore & { healthy: boolean } {
  const carts = new Map<string, Record<string, number>>();
  const cart = (u: string) => carts.get(u) ?? carts.set(u, {}).get(u)!;
  return {
    healthy: true,
    async get(u) {
      return { ...cart(u) };
    },
    async add(u, p, q) {
      const c = cart(u);
      c[p] = Math.min((c[p] ?? 0) + q, MAX_QTY);
      return c[p];
    },
    async set(u, p, q) {
      cart(u)[p] = q;
    },
    async remove(u, p) {
      delete cart(u)[p];
    },
    async clear(u) {
      carts.delete(u);
    },
    async ping() {
      if (!this.healthy) throw new Error('redis down');
    },
  };
}

function setup() {
  const store = memoryStore();
  const app = createApp({
    store,
    internalToken: INTERNAL,
    catalog: { getMany: async (ids) => [P1, P2, SALE, GONE].filter((p) => ids.includes(p.id)) },
  });
  const user = randomUUID();
  const as = <T extends request.Test>(t: T) => t.set('x-internal-token', INTERNAL).set('x-user-id', user);
  return { app, store, as, user };
}

describe('cart-service', () => {
  it('requires a gateway-authenticated user', async () => {
    const { app } = setup();
    expect((await request(app).get('/cart')).status).toBe(401);
    expect((await request(app).get('/cart').set('x-user-id', randomUUID())).status).toBe(401);
    expect((await request(app).get('/cart').set('x-internal-token', INTERNAL).set('x-user-id', 'nope')).status).toBe(401);
  });

  it('adds items and prices them from the catalogue', async () => {
    const { app, as } = setup();
    await as(request(app).post('/cart/items')).send({ productId: P1.id, quantity: 2 });
    const res = await as(request(app).post('/cart/items')).send({ productId: P2.id });
    expect(res.status).toBe(201);
    expect(res.body.itemCount).toBe(3);
    expect(res.body.totalCents).toBe(2 * 1000 + 250);
    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['Halcyon', 'Pebble']);
  });

  it('caps quantities and rejects unknown products', async () => {
    const { app, as } = setup();
    await as(request(app).post('/cart/items')).send({ productId: P1.id, quantity: 10 });
    const capped = await as(request(app).post('/cart/items')).send({ productId: P1.id, quantity: 5 });
    expect(capped.body.items[0].quantity).toBe(MAX_QTY);

    const unknown = await as(request(app).post('/cart/items')).send({ productId: randomUUID() });
    expect(unknown.status).toBe(404);
    const invalid = await as(request(app).post('/cart/items')).send({ productId: P1.id, quantity: 99 });
    expect(invalid.status).toBe(400);
  });

  it('updates, removes and clears', async () => {
    const { app, as } = setup();
    await as(request(app).post('/cart/items')).send({ productId: P1.id });
    await as(request(app).post('/cart/items')).send({ productId: P2.id });

    const updated = await as(request(app).put(`/cart/items/${P1.id}`)).send({ quantity: 4 });
    expect(updated.body.items.find((i: { productId: string }) => i.productId === P1.id).quantity).toBe(4);

    const zero = await as(request(app).put(`/cart/items/${P1.id}`)).send({ quantity: 0 });
    expect(zero.body.items).toHaveLength(1);

    const removed = await as(request(app).delete(`/cart/items/${P2.id}`));
    expect(removed.body.items).toHaveLength(0);

    await as(request(app).post('/cart/items')).send({ productId: P2.id });
    expect((await as(request(app).delete('/cart'))).status).toBe(204);
    expect((await as(request(app).get('/cart'))).body.itemCount).toBe(0);
  });

  it('reports readiness from Redis', async () => {
    const { app, store } = setup();
    expect((await request(app).get('/health/ready')).status).toBe(200);
    store.healthy = false;
    expect((await request(app).get('/health/ready')).status).toBe(503);
  });

  it('applies catalogue discounts and reports savings', async () => {
    const { app, as } = setup();
    const res = await as(request(app).post('/cart/items')).send({ productId: SALE.id, quantity: 2 });
    expect(res.body).toMatchObject({ subtotalCents: 4000, discountCents: 1000, totalCents: 3000, allAvailable: true });
    expect(res.body.items[0]).toMatchObject({
      sku: 'WRK-LUM-01',
      unitPriceCents: 1500,
      originalUnitPriceCents: 2000,
      discountPercent: 25,
      imageUrl: '/api/products/x/image',
      available: true,
    });
  });

  it('refuses unavailable products and quantities above stock', async () => {
    const { app, as, store, user } = setup();
    const gone = await as(request(app).post('/cart/items')).send({ productId: GONE.id });
    expect(gone.status).toBe(409);
    expect(gone.body.error).toBe('product_unavailable');

    await as(request(app).post('/cart/items')).send({ productId: SALE.id, quantity: 3 });
    const more = await as(request(app).post('/cart/items')).send({ productId: SALE.id });
    expect(more.body).toMatchObject({ error: 'insufficient_stock', details: { available: 3 } });
    expect((await as(request(app).put(`/cart/items/${SALE.id}`)).send({ quantity: 5 })).status).toBe(409);
    expect((await as(request(app).put(`/cart/items/${randomUUID()}`)).send({ quantity: 1 })).status).toBe(404);

    // A product that became unavailable after it was added is flagged, not dropped.
    await store.set(user, GONE.id, 1);
    const cart = await as(request(app).get('/cart'));
    expect(cart.body.allAvailable).toBe(false);
    expect(cart.body.items.find((i: { productId: string }) => i.productId === GONE.id).available).toBe(false);
  });
});
