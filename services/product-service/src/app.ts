import express, { type Express } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { errorHandler, HttpError, isUuid, notFound, requireAdmin, requireInternal } from './lib/http';
import { instrument } from './lib/observability';

export const PRODUCT_STATUSES = ['ACTIVE', 'OUT_OF_STOCK', 'ARCHIVED'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/** Row as stored. */
export interface ProductRecord {
  id: string;
  sku: string;
  name: string;
  description: string;
  priceCents: number;
  category: string;
  stock: number;
  accent: string;
  rating: number;
  status: ProductStatus;
  discountPercent: number;
  imageKey: string | null;
  updatedAt: Date;
}

/** Shape served to clients: the record plus derived pricing / availability. */
export interface Product extends Omit<ProductRecord, 'imageKey' | 'updatedAt'> {
  finalPriceCents: number;
  available: boolean;
  imageUrl: string | null;
}

export interface ProductQuery {
  q?: string;
  category?: string;
  ids?: string[];
  status?: ProductStatus;
  /** false (default) hides archived products from the shop. */
  includeArchived?: boolean;
  limit: number;
}

export type ProductInput = Omit<ProductRecord, 'id' | 'imageKey' | 'updatedAt'>;

export interface ProductRepository {
  list(query: ProductQuery): Promise<ProductRecord[]>;
  findById(id: string): Promise<ProductRecord | null>;
  categories(): Promise<{ name: string; count: number }[]>;
  /** Must throw HttpError(409, 'sku_taken') on a duplicate SKU. */
  create(data: ProductInput): Promise<ProductRecord>;
  update(id: string, data: Partial<ProductInput> & { imageKey?: string | null }): Promise<ProductRecord>;
  /** Atomically takes `quantity` units if at least that many are in stock; returns the new stock or null. */
  decrementStock(id: string, quantity: number): Promise<number | null>;
  ping(): Promise<void>;
}

/** Product photos (Amazon S3 in the cluster). */
export interface MediaStore {
  readonly enabled: boolean;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: Buffer; contentType: string } | null>;
}

export const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export function finalPrice(priceCents: number, discountPercent: number): number {
  return Math.round((priceCents * (100 - discountPercent)) / 100);
}

export function present(p: ProductRecord): Product {
  const { imageKey, updatedAt, ...rest } = p;
  return {
    ...rest,
    finalPriceCents: finalPrice(p.priceCents, p.discountPercent),
    available: p.status === 'ACTIVE' && p.stock > 0,
    imageUrl: imageKey ? `/api/products/${p.id}/image?v=${updatedAt.getTime()}` : null,
  };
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

const adminListSchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
  category: z.string().trim().max(50).optional(),
});

const productFields = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{2,31}$/, 'SKU: 3-32 letters, digits or dashes'),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(5).max(1000),
  priceCents: z.number().int().min(1).max(10_000_000),
  category: z.string().trim().min(2).max(40),
  stock: z.number().int().min(0).max(1_000_000),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  rating: z.number().min(0).max(5),
  status: z.enum(PRODUCT_STATUSES),
  discountPercent: z.number().int().min(0).max(90),
});

const createSchema = productFields.extend({
  accent: productFields.shape.accent.default('#13254d'),
  rating: productFields.shape.rating.default(4.5),
  status: productFields.shape.status.default('ACTIVE'),
  discountPercent: productFields.shape.discountPercent.default(0),
});

/** No defaults here: a PATCH must only touch the fields it names. */
const patchSchema = productFields.partial().strict();

const decrementSchema = z.object({
  items: z
    .array(z.object({ productId: z.string().refine(isUuid), quantity: z.number().int().min(1).max(1000) }))
    .min(1)
    .max(50),
});

/**
 * Catalog reads are public (proxied by the gateway without authentication)
 * and also used service-to-service by cart-service and order-service.
 * Catalogue management is admin-only (admin-service on the admin node).
 */
export function createApp(deps: { products: ProductRepository; media?: MediaStore; internalToken?: string }): Express {
  const internalToken = deps.internalToken ?? '';
  const admin = requireAdmin(internalToken);
  const app = express();
  instrument(app);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));

  async function mustFind(id: string): Promise<ProductRecord> {
    const product = isUuid(id) ? await deps.products.findById(id) : null;
    if (!product) throw new HttpError(404, 'product_not_found');
    return product;
  }

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      await deps.products.ping();
      res.json({ status: 'ok', media: deps.media?.enabled ? 's3' : 'disabled' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  // ------------------------------------------------------------ public
  app.get('/products', async (req, res) => {
    const query = listSchema.parse(req.query);
    const items = await deps.products.list({
      q: query.q || undefined,
      category: query.category || undefined,
      ids: query.ids,
      // A cart may still reference an archived product: show it as unavailable.
      includeArchived: Boolean(query.ids),
      limit: query.limit,
    });
    res.set('Cache-Control', 'public, max-age=15');
    res.json({ items: items.map(present), count: items.length });
  });

  app.get('/products/categories', async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ items: await deps.products.categories() });
  });

  app.get('/products/:id', async (req, res) => {
    const product = await mustFind(req.params.id);
    if (product.status === 'ARCHIVED') throw new HttpError(404, 'product_not_found');
    res.set('Cache-Control', 'public, max-age=15');
    res.json(present(product));
  });

  app.get('/products/:id/image', async (req, res) => {
    const product = await mustFind(req.params.id);
    const image = product.imageKey && deps.media?.enabled ? await deps.media.get(product.imageKey) : null;
    if (!image) throw new HttpError(404, 'image_not_found');
    res.set('Cache-Control', 'public, max-age=86400, immutable');
    res.type(image.contentType).send(image.body);
  });

  // ------------------------------------------------------------ internal
  /** Called by order-service after a successful payment. */
  app.post('/internal/stock/decrement', requireInternal(internalToken), express.json({ limit: '8kb' }), async (req, res) => {
    const { items } = decrementSchema.parse(req.body);
    const results = [];
    for (const item of items) {
      const left = await deps.products.decrementStock(item.productId, item.quantity);
      results.push({ productId: item.productId, ok: left !== null, stock: left });
    }
    res.json({ items: results });
  });

  // ------------------------------------------------------------ admin
  app.get('/admin/products', ...admin, async (req, res) => {
    const query = adminListSchema.parse(req.query);
    const items = await deps.products.list({
      q: query.q || undefined,
      category: query.category || undefined,
      status: query.status,
      includeArchived: true,
      limit: 100,
    });
    const all = items.map(present);
    res.json({
      items: all,
      summary: {
        total: all.length,
        lowStock: all.filter((p) => p.status !== 'ARCHIVED' && p.stock > 0 && p.stock <= 10).length,
        outOfStock: all.filter((p) => p.status === 'OUT_OF_STOCK' || (p.status === 'ACTIVE' && p.stock === 0)).length,
        discounted: all.filter((p) => p.discountPercent > 0 && p.status !== 'ARCHIVED').length,
      },
      media: deps.media?.enabled ? 's3' : 'disabled',
    });
  });

  app.get('/admin/products/:id', ...admin, async (req, res) => {
    res.json(present(await mustFind(req.params.id)));
  });

  app.post('/admin/products', ...admin, express.json({ limit: '16kb' }), async (req, res) => {
    const body = createSchema.parse(req.body);
    const created = await deps.products.create(body);
    req.log.info({ productId: created.id, sku: created.sku }, 'product created');
    res.status(201).json(present(created));
  });

  app.patch('/admin/products/:id', ...admin, express.json({ limit: '16kb' }), async (req, res) => {
    await mustFind(req.params.id);
    const body = patchSchema.parse(req.body);
    if (Object.keys(body).length === 0) throw new HttpError(400, 'nothing_to_update');
    const updated = await deps.products.update(req.params.id, body);
    req.log.info({ productId: updated.id, fields: Object.keys(body) }, 'product updated');
    res.json(present(updated));
  });

  /** Archive instead of delete: past orders keep referring to the product. */
  app.delete('/admin/products/:id', ...admin, async (req, res) => {
    await mustFind(req.params.id);
    res.json(present(await deps.products.update(req.params.id, { status: 'ARCHIVED' })));
  });

  app.put(
    '/admin/products/:id/image',
    ...admin,
    express.raw({ type: Object.keys(IMAGE_TYPES), limit: MAX_IMAGE_BYTES }),
    async (req, res) => {
      const product = await mustFind(req.params.id);
      if (!deps.media?.enabled) throw new HttpError(503, 'media_storage_unavailable');
      const contentType = String(req.get('content-type') ?? '').split(';')[0];
      if (!IMAGE_TYPES[contentType] || !Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new HttpError(415, 'unsupported_image');
      }
      const key = `products/${product.id}/${Date.now()}.${IMAGE_TYPES[contentType]}`;
      await deps.media.put(key, req.body, contentType);
      const updated = await deps.products.update(product.id, { imageKey: key });
      req.log.info({ productId: product.id, bytes: req.body.length }, 'product image uploaded');
      res.json(present(updated));
    },
  );

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
