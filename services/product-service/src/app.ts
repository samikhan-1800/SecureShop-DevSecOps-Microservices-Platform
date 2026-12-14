import express, { type Express } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { errorHandler, HttpError, isUuid, notFound } from './lib/http';
import { instrument } from './lib/observability';

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  priceCents: number;
  category: string;
  stock: number;
  accent: string;
  rating: number;
}

export interface ProductQuery {
  q?: string;
  category?: string;
  ids?: string[];
  limit: number;
}

export interface ProductRepository {
  list(query: ProductQuery): Promise<Product[]>;
  findById(id: string): Promise<Product | null>;
  categories(): Promise<{ name: string; count: number }[]>;
  ping(): Promise<void>;
}

const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(50).optional(),
  ids: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined))
    .refine((v) => !v || (v.length <= 50 && v.every(isUuid)), 'ids must be up to 50 UUIDs'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/**
 * Catalog reads are public (proxied by the gateway without authentication)
 * and also used service-to-service by cart-service and order-service.
 */
export function createApp(deps: { products: ProductRepository }): Express {
  const app = express();
  instrument(app);
  app.use(helmet());

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      await deps.products.ping();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.get('/products', async (req, res) => {
    const query = listSchema.parse(req.query);
    const items = await deps.products.list({
      q: query.q || undefined,
      category: query.category || undefined,
      ids: query.ids,
      limit: query.limit,
    });
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ items, count: items.length });
  });

  app.get('/products/categories', async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ items: await deps.products.categories() });
  });

  app.get('/products/:id', async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'product_not_found');
    const product = await deps.products.findById(req.params.id);
    if (!product) throw new HttpError(404, 'product_not_found');
    res.set('Cache-Control', 'public, max-age=30');
    res.json(product);
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
