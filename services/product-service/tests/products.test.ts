import request from 'supertest';
import { createApp, type Product, type ProductRepository } from '../src/app';

const catalog: Product[] = [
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
  },
];

function memoryRepo(): ProductRepository & { healthy: boolean } {
  return {
    healthy: true,
    async list({ q, category, ids, limit }) {
      return catalog
        .filter((p) => !ids || ids.includes(p.id))
        .filter((p) => !category || p.category.toLowerCase() === category.toLowerCase())
        .filter((p) => !q || `${p.name} ${p.description}`.toLowerCase().includes(q.toLowerCase()))
        .slice(0, limit);
    },
    async findById(id) {
      return catalog.find((p) => p.id === id) ?? null;
    },
    async categories() {
      return [
        { name: 'Audio', count: 1 },
        { name: 'Home', count: 1 },
      ];
    },
    async ping() {
      if (!this.healthy) throw new Error('down');
    },
  };
}

describe('product-service', () => {
  const repo = memoryRepo();
  const app = createApp({ products: repo });

  it('lists products', async () => {
    const res = await request(app).get('/products');
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.headers['cache-control']).toContain('max-age');
  });

  it('searches and filters', async () => {
    expect((await request(app).get('/products?q=coffee')).body.items[0].sku).toBe('HOM-001');
    expect((await request(app).get('/products?category=audio')).body.items[0].sku).toBe('AUD-001');
  });

  it('fetches a batch by ids (used by cart-service)', async () => {
    const res = await request(app).get(`/products?ids=${catalog[1].id}`);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].id).toBe(catalog[1].id);
  });

  it('rejects malformed id lists and limits', async () => {
    expect((await request(app).get('/products?ids=1,2')).status).toBe(400);
    expect((await request(app).get('/products?limit=1000')).status).toBe(400);
  });

  it('returns one product or 404', async () => {
    expect((await request(app).get(`/products/${catalog[0].id}`)).body.name).toBe('Halcyon Headphones');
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
    expect((await request(app).get('/health/ready')).status).toBe(200);
    repo.healthy = false;
    expect((await request(app).get('/health/ready')).status).toBe(503);
    repo.healthy = true;
  });
});
