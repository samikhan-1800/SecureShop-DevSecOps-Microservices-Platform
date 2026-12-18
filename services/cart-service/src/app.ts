import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import client from 'prom-client';
import { z } from 'zod';
import { errorHandler, HttpError, isUuid, notFound, requireUser } from './lib/http';
import { instrument, registry } from './lib/observability';

export const MAX_QTY = 10;

/** Cart persistence: productId -> quantity, per user. */
export interface CartStore {
  get(userId: string): Promise<Record<string, number>>;
  add(userId: string, productId: string, quantity: number): Promise<number>;
  set(userId: string, productId: string, quantity: number): Promise<void>;
  remove(userId: string, productId: string): Promise<void>;
  clear(userId: string): Promise<void>;
  ping(): Promise<void>;
}

export interface CatalogProduct {
  id: string;
  name: string;
  priceCents: number;
  accent: string;
  category: string;
  stock: number;
  sku?: string;
  /** Present once product-service serves discounts; falls back to priceCents. */
  finalPriceCents?: number;
  discountPercent?: number;
  available?: boolean;
  imageUrl?: string | null;
}

const unitPrice = (p: CatalogProduct) => p.finalPriceCents ?? p.priceCents;
const isAvailable = (p: CatalogProduct) => p.available ?? p.stock > 0;

export interface ProductCatalog {
  getMany(ids: string[], req?: Request): Promise<CatalogProduct[]>;
}

const itemsAdded = new client.Counter({
  name: 'cart_items_added_total',
  help: 'Items added to carts',
  registers: [registry],
});

const addSchema = z.object({
  productId: z.string().refine(isUuid, 'productId must be a UUID'),
  quantity: z.number().int().min(1).max(MAX_QTY).default(1),
});
const setSchema = z.object({ quantity: z.number().int().min(0).max(MAX_QTY) });

export function createApp(deps: { store: CartStore; catalog: ProductCatalog; internalToken: string }): Express {
  const app = express();
  instrument(app);
  app.use(helmet());
  app.use(express.json({ limit: '8kb' }));

  /** Cart enriched with live catalogue prices (never trust client prices). */
  async function view(userId: string, req: Request) {
    const raw = await deps.store.get(userId);
    const ids = Object.keys(raw);
    const products = ids.length ? await deps.catalog.getMany(ids, req) : [];
    const items = products
      .filter((p) => raw[p.id] > 0)
      .map((p) => ({
        productId: p.id,
        sku: p.sku ?? '',
        name: p.name,
        category: p.category,
        accent: p.accent,
        imageUrl: p.imageUrl ?? null,
        unitPriceCents: unitPrice(p),
        originalUnitPriceCents: p.priceCents,
        discountPercent: p.discountPercent ?? 0,
        quantity: raw[p.id],
        lineTotalCents: unitPrice(p) * raw[p.id],
        available: isAvailable(p) && raw[p.id] <= p.stock,
        stock: p.stock,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const subtotalCents = items.reduce((n, i) => n + i.originalUnitPriceCents * i.quantity, 0);
    const totalCents = items.reduce((n, i) => n + i.lineTotalCents, 0);
    return {
      items,
      itemCount: items.reduce((n, i) => n + i.quantity, 0),
      subtotalCents,
      discountCents: subtotalCents - totalCents,
      totalCents,
      allAvailable: items.every((i) => i.available),
    };
  }

  async function product(productId: string, req: Request): Promise<CatalogProduct> {
    const [found] = await deps.catalog.getMany([productId], req);
    if (!found) throw new HttpError(404, 'product_not_found');
    return found;
  }

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      await deps.store.ping();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  const user = requireUser(deps.internalToken);

  app.get('/cart', ...user, async (req, res) => {
    res.json(await view(res.locals.userId as string, req));
  });

  app.post('/cart/items', ...user, async (req, res) => {
    const body = addSchema.parse(req.body);
    const found = await product(body.productId, req);
    if (!isAvailable(found)) throw new HttpError(409, 'product_unavailable');
    const inCart = (await deps.store.get(res.locals.userId as string))[body.productId] ?? 0;
    if (inCart + body.quantity > found.stock) throw new HttpError(409, 'insufficient_stock', { available: found.stock });
    await deps.store.add(res.locals.userId as string, body.productId, body.quantity);
    itemsAdded.inc(body.quantity);
    res.status(201).json(await view(res.locals.userId as string, req));
  });

  app.put('/cart/items/:productId', ...user, async (req, res) => {
    const productId = String(req.params.productId);
    if (!isUuid(productId)) throw new HttpError(404, 'item_not_found');
    const { quantity } = setSchema.parse(req.body);
    if (quantity > 0) {
      const found = await product(productId, req);
      if (quantity > found.stock) throw new HttpError(409, 'insufficient_stock', { available: found.stock });
    }
    if (quantity === 0) await deps.store.remove(res.locals.userId as string, productId);
    else await deps.store.set(res.locals.userId as string, productId, quantity);
    res.json(await view(res.locals.userId as string, req));
  });

  app.delete('/cart/items/:productId', ...user, async (req, res) => {
    await deps.store.remove(res.locals.userId as string, String(req.params.productId));
    res.json(await view(res.locals.userId as string, req));
  });

  app.delete('/cart', ...user, async (_req, res) => {
    await deps.store.clear(res.locals.userId as string);
    res.status(204).end();
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
