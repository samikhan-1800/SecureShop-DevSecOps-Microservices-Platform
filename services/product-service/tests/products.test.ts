import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  createApp,
  finalPrice,
  type MediaStore,
  type ProductRecord,
  type ProductRepository,
} from '../src/app';
import { HttpError } from '../src/lib/http';

const INTERNAL = 'internal-test-token';

const seed = (): ProductRecord[] => [
  {
    id: '6f1c2b6e-1d3a-4c55-9a3e-0b1e5d1a0001',
    sku: 'AUD-001',
    name: 'Halcyon Headphones',
    description: 'Wireless, quiet, warm.',
    priceCents: 12900,
    category: 'Audio',
    stock: 10,
    accent: '#d9482b',
    rating: 4.7,
    status: 'ACTIVE',
    discountPercent: 0,
    imageKey: null,
    updatedAt: new Date(1),
  },
  {
    id: '6f1c2b6e-1d3a-4c55-9a3e-0b1e5d1a0002',
    sku: 'HOM-001',
    name: 'Ember Mug',
    description: 'Keeps coffee at temperature.',
    priceCents: 4900,
    category: 'Home',
    stock: 3,
    accent: '#1f6b57',
    rating: 4.2,
    status: 'ACTIVE',
    discountPercent: 20,
    imageKey: null,
    updatedAt: new Date(1),
  },
  {
    id: '6f1c2b6e-1d3a-4c55-9a3e-0b1e5d1a0003',
    sku: 'OLD-001',
    name: 'Retired Lamp',
    description: 'No longer sold here.',
    priceCents: 2000,
    category: 'Home',
    stock: 5,
    accent: '#1f6b57',
    rating: 4,
    status: 'ARCHIVED',
    discountPercent: 0,
    imageKey: null,
    updatedAt: new Date(1),
  },
];

function memoryRepo(): ProductRepository & { healthy: boolean; rows: ProductRecord[] } {
  const rows = seed();
  return {
    rows,
    healthy: true,
    async list({ q, category, ids, status, includeArchived, limit }) {
      return rows
        .filter((p) => !ids || ids.includes(p.id))
        .filter((p) => (status ? p.status === status : includeArchived || p.status !== 'ARCHIVED'))
        .filter((p) => !category || p.category.toLowerCase() === category.toLowerCase())
        .filter((p) => !q || `${p.name} ${p.description} ${p.sku}`.toLowerCase().includes(q.toLowerCase()))
        .slice(0, limit);
    },
    async findById(id) {
      return rows.find((p) => p.id === id) ?? null;
    },
    async categories() {
      return [
        { name: 'Audio', count: 1 },
        { name: 'Home', count: 1 },
      ];
    },
    async create(data) {
      if (rows.some((p) => p.sku === data.sku)) throw new HttpError(409, 'sku_taken');
      const row: ProductRecord = { ...data, id: randomUUID(), imageKey: null, updatedAt: new Date() };
      rows.push(row);
      return { ...row };
    },
    async update(id, data) {
      const row = rows.find((p) => p.id === id)!;
      Object.assign(row, data, { updatedAt: new Date() });
      return { ...row };
    },
    async decrementStock(id, quantity) {
      const row = rows.find((p) => p.id === id);
      if (!row || row.stock < quantity) return null;
      row.stock -= quantity;
      return row.stock;
    },
    async ping() {
      if (!this.healthy) throw new Error('down');
    },
  };
}

function memoryMedia(enabled = true): MediaStore & { objects: Map<string, { body: Buffer; contentType: string }> } {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  return {
    enabled,
    objects,
    async put(key, body, contentType) {
      objects.set(key, { body, contentType });
    },
    get: async (key) => objects.get(key) ?? null,
  };
}

function setup(media: MediaStore | undefined = memoryMedia()) {
  const repo = memoryRepo();
  const app = createApp({ products: repo, media, internalToken: INTERNAL });
  const admin = (t: request.Test) =>
    t.set('x-internal-token', INTERNAL).set('x-user-id', randomUUID()).set('x-user-role', 'ADMIN');
  return { repo, app, admin };
}

const newProduct = {
  sku: 'wrk-new-01',
  name: 'Nimbus Monitor Arm',
  description: 'Gas-spring arm for one 32 inch display.',
  priceCents: 8900,
  category: 'Workspace',
  stock: 25,
};

describe('product-service: shop', () => {
  const { app, repo } = setup();

  it('lists products with derived price and availability, hiding archived ones', async () => {
    const res = await request(app).get('/products');
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.headers['cache-control']).toContain('max-age');
    const mug = res.body.items.find((p: { sku: string }) => p.sku === 'HOM-001');
    expect(mug).toMatchObject({ finalPriceCents: 3920, discountPercent: 20, available: true, imageUrl: null });
    expect(mug.imageKey).toBeUndefined();
  });

  it('searches and filters', async () => {
    expect((await request(app).get('/products?q=coffee')).body.items[0].sku).toBe('HOM-001');
    expect((await request(app).get('/products?category=audio')).body.items[0].sku).toBe('AUD-001');
  });

  it('fetches a batch by ids, including archived ones (used by cart-service)', async () => {
    const res = await request(app).get(`/products?ids=${repo.rows[1].id},${repo.rows[2].id}`);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items.find((p: { sku: string }) => p.sku === 'OLD-001').available).toBe(false);
  });

  it('rejects malformed id lists and limits', async () => {
    expect((await request(app).get('/products?ids=1,2')).status).toBe(400);
    expect((await request(app).get('/products?limit=1000')).status).toBe(400);
  });

  it('returns one product or 404 (archived products are hidden)', async () => {
    expect((await request(app).get(`/products/${repo.rows[0].id}`)).body.name).toBe('Halcyon Headphones');
    expect((await request(app).get(`/products/${repo.rows[2].id}`)).status).toBe(404);
    expect((await request(app).get('/products/00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await request(app).get('/products/not-a-uuid')).status).toBe(404);
  });

  it('lists categories', async () => {
    const res = await request(app).get('/products/categories');
    expect(res.body.items).toEqual([
      { name: 'Audio', count: 1 },
      { name: 'Home', count: 1 },
    ]);
  });

  it('reports readiness', async () => {
    const ready = await request(app).get('/health/ready');
    expect(ready.body).toEqual({ status: 'ok', media: 's3' });
    repo.healthy = false;
    expect((await request(app).get('/health/ready')).status).toBe(503);
    repo.healthy = true;
    expect((await request(app).get('/health/live')).status).toBe(200);
  });

  it('computes discounted prices', () => {
    expect(finalPrice(4900, 20)).toBe(3920);
    expect(finalPrice(999, 0)).toBe(999);
    expect(finalPrice(1000, 33)).toBe(670);
  });
});

describe('product-service: admin catalogue', () => {
  it('requires an admin identity from the gateway', async () => {
    const { app } = setup();
    expect((await request(app).get('/admin/products')).status).toBe(401);
    const customer = await request(app)
      .get('/admin/products')
      .set('x-internal-token', INTERNAL)
      .set('x-user-id', randomUUID())
      .set('x-user-role', 'CUSTOMER');
    expect(customer.status).toBe(403);
  });

  it('lists everything with a stock summary', async () => {
    const { app, admin, repo } = setup();
    repo.rows[0].stock = 0;
    const res = await admin(request(app).get('/admin/products'));
    expect(res.body.items).toHaveLength(3);
    expect(res.body.summary).toEqual({ total: 3, lowStock: 1, outOfStock: 1, discounted: 1 });
    expect(res.body.media).toBe('s3');
    expect((await admin(request(app).get('/admin/products?status=ARCHIVED'))).body.items).toHaveLength(1);
    expect((await admin(request(app).get(`/admin/products/${repo.rows[2].id}`))).body.sku).toBe('OLD-001');
  });

  it('creates products and rejects duplicates and bad input', async () => {
    const { app, admin } = setup();
    const res = await admin(request(app).post('/admin/products')).send(newProduct);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ sku: 'WRK-NEW-01', status: 'ACTIVE', available: true, finalPriceCents: 8900 });
    expect((await request(app).get('/products?category=workspace')).body.items).toHaveLength(1);

    expect((await admin(request(app).post('/admin/products')).send(newProduct)).status).toBe(409);
    expect((await admin(request(app).post('/admin/products')).send({ ...newProduct, sku: 'x', priceCents: 0 })).status).toBe(400);
  });

  it('updates price, stock, status and discount', async () => {
    const { app, admin, repo } = setup();
    const id = repo.rows[0].id;
    const res = await admin(request(app).patch(`/admin/products/${id}`)).send({ discountPercent: 25, stock: 4 });
    expect(res.body).toMatchObject({ discountPercent: 25, finalPriceCents: 9675, stock: 4 });

    const out = await admin(request(app).patch(`/admin/products/${id}`)).send({ status: 'OUT_OF_STOCK' });
    expect(out.body.available).toBe(false);
    expect((await request(app).get(`/products/${id}`)).body.available).toBe(false);

    expect((await admin(request(app).patch(`/admin/products/${id}`)).send({})).status).toBe(400);
    expect((await admin(request(app).patch(`/admin/products/${id}`)).send({ discountPercent: 95 })).status).toBe(400);
    expect((await admin(request(app).patch(`/admin/products/${id}`)).send({ unknown: 1 })).status).toBe(400);
    expect((await admin(request(app).patch(`/admin/products/${randomUUID()}`)).send({ stock: 1 })).status).toBe(404);
  });

  it('archives instead of deleting', async () => {
    const { app, admin, repo } = setup();
    const res = await admin(request(app).delete(`/admin/products/${repo.rows[0].id}`));
    expect(res.body.status).toBe('ARCHIVED');
    expect((await request(app).get('/products')).body.count).toBe(1);
  });

  it('uploads a product photo to object storage and serves it', async () => {
    const media = memoryMedia();
    const { app, admin, repo } = setup(media);
    const id = repo.rows[0].id;
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const res = await admin(request(app).put(`/admin/products/${id}/image`)).set('content-type', 'image/png').send(png);
    expect(res.status).toBe(200);
    expect(res.body.imageUrl).toMatch(new RegExp(`^/api/products/${id}/image\\?v=\\d+$`));
    expect([...media.objects.keys()][0]).toMatch(new RegExp(`^products/${id}/\\d+\\.png$`));

    const img = await request(app).get(`/products/${id}/image`);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(img.body as Buffer, png)).toBe(0);

    expect((await request(app).get(`/products/${repo.rows[1].id}/image`)).status).toBe(404);
    const bad = await admin(request(app).put(`/admin/products/${id}/image`)).set('content-type', 'text/plain').send('hello');
    expect(bad.status).toBe(415);
  });

  it('reports when object storage is not configured', async () => {
    const { app, admin, repo } = setup(memoryMedia(false));
    const res = await admin(request(app).put(`/admin/products/${repo.rows[0].id}/image`))
      .set('content-type', 'image/jpeg')
      .send(Buffer.from([1, 2, 3]));
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('media_storage_unavailable');
  });
});

describe('product-service: stock reservation', () => {
  it('decrements stock for paid orders without overselling', async () => {
    const { app, repo } = setup(undefined);
    const call = (items: object[]) =>
      request(app).post('/internal/stock/decrement').set('x-internal-token', INTERNAL).send({ items });
    const res = await call([
      { productId: repo.rows[1].id, quantity: 2 },
      { productId: repo.rows[0].id, quantity: 50 },
    ]);
    expect(res.body.items).toEqual([
      { productId: repo.rows[1].id, ok: true, stock: 1 },
      { productId: repo.rows[0].id, ok: false, stock: null },
    ]);
    expect((await request(app).post('/internal/stock/decrement').send({ items: [] })).status).toBe(401);
    expect((await call([])).status).toBe(400);
  });
});
