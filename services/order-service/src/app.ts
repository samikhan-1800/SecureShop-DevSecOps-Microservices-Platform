import { randomUUID } from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import client from 'prom-client';
import { z } from 'zod';
import {
  canTransition,
  cardBrand,
  computeStats,
  CUSTOMER_CANCELLABLE,
  notificationOrder,
  ORDER_STATUSES,
  receiptNumber,
  type Order,
  type OrderItem,
  type OrderStatus,
  type ShippingAddress,
} from './domain';
import { errorHandler, HttpError, isUuid, notFound, requireAdmin, requireUser } from './lib/http';
import { instrument, registry } from './lib/observability';
import { buildReceipt } from './receipt';

/** The gateway URI-encodes the display name (headers are ASCII-only). */
function headerName(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export type { Order, OrderItem, OrderStatus } from './domain';

export interface NewOrder {
  id: string;
  userId: string;
  totalCents: number;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  customerEmail: string;
  customerName: string;
  shippingAddress: ShippingAddress | null;
  items: OrderItem[];
}

export interface OrderSearch {
  status?: OrderStatus;
  q?: string;
  userId?: string;
  skip: number;
  take: number;
}

export interface OrderRepository {
  createPending(input: NewOrder): Promise<Order>;
  markPaid(id: string, payment: { paymentId: string; last4: string | null; brand: string }): Promise<Order>;
  markFailed(id: string, reason: string): Promise<Order>;
  setStatus(id: string, change: { status: OrderStatus; note: string | null; actor: string; trackingNumber?: string | null }): Promise<Order>;
  listByUser(userId: string): Promise<Order[]>;
  findById(id: string): Promise<Order | null>;
  search(query: OrderSearch): Promise<{ items: Order[]; total: number }>;
  /** Orders created since `since` (for the dashboard). */
  since(since: Date): Promise<Order[]>;
  ping(): Promise<void>;
}

export interface CartSnapshot {
  items: {
    productId: string;
    sku?: string;
    name: string;
    unitPriceCents: number;
    originalUnitPriceCents?: number;
    discountPercent?: number;
    quantity: number;
    available?: boolean;
  }[];
  totalCents: number;
}

export interface Card {
  number: string;
  expiry: string;
  cvc: string;
  name: string;
}

export type NotificationType = 'order_confirmation' | 'order_status';

export interface Downstream {
  getCart(userId: string, req: Request): Promise<CartSnapshot>;
  clearCart(userId: string, req: Request): Promise<void>;
  charge(
    input: { orderRef: string; amountCents: number; card: Card },
    req: Request,
  ): Promise<{ id: string; status: 'approved' | 'declined'; reason?: string; last4?: string }>;
  reserveStock(items: { productId: string; quantity: number }[], req: Request): Promise<void>;
  notify(type: NotificationType, order: Order, req: Request, note?: string | null): Promise<void>;
}

const ordersCreated = new client.Counter({
  name: 'orders_created_total',
  help: 'Orders by final status',
  labelNames: ['status'] as const,
  registers: [registry],
});

const statusChanges = new client.Counter({
  name: 'order_status_changes_total',
  help: 'Order status transitions by target status and actor type',
  labelNames: ['status', 'actor'] as const,
  registers: [registry],
});

const addressSchema = z.object({
  fullName: z.string().trim().min(1).max(80),
  phone: z
    .string()
    .trim()
    .regex(/^[+()\d\s-]{6,32}$/, 'enter a valid phone number'),
  line1: z.string().trim().min(1).max(120),
  line2: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => v || null),
  city: z.string().trim().min(1).max(60),
  state: z.string().trim().min(1).max(60),
  postalCode: z.string().trim().min(2).max(16),
  country: z.string().trim().min(2).max(60),
});

const checkoutSchema = z.object({
  card: z.object({
    number: z.string().trim().min(12).max(23),
    expiry: z.string().trim().regex(/^\d{2}\/\d{2}$/, 'expiry must be MM/YY'),
    cvc: z.string().trim().regex(/^\d{3,4}$/, 'cvc must be 3-4 digits'),
    name: z.string().trim().min(1).max(80),
  }),
  shippingAddress: addressSchema.optional(),
});

const searchSchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  userId: z
    .string()
    .refine(isUuid)
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const statusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  note: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => v || null),
  trackingNumber: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v) => v || undefined),
});

export function createApp(deps: {
  orders: OrderRepository;
  downstream: Downstream;
  internalToken: string;
  now?: () => Date;
}): Express {
  const now = deps.now ?? (() => new Date());
  const app = express();
  instrument(app);
  app.use(helmet());
  app.use(express.json({ limit: '8kb' }));

  const user = requireUser(deps.internalToken);
  const admin = requireAdmin(deps.internalToken);

  /** Notifications are best effort: they never fail the request that triggered them. */
  function notify(type: NotificationType, order: Order, req: Request, note?: string | null) {
    deps.downstream.notify(type, order, req, note).catch((err: unknown) => req.log.warn({ err, orderId: order.id }, 'notification failed'));
  }

  async function ownOrder(req: Request, res: Response): Promise<Order> {
    const id = String(req.params.id);
    const order = isUuid(id) ? await deps.orders.findById(id) : null;
    // Someone else's order is reported as "not found", never "forbidden".
    if (!order || order.userId !== res.locals.userId) throw new HttpError(404, 'order_not_found');
    return order;
  }

  async function anyOrder(req: Request): Promise<Order> {
    const id = String(req.params.id);
    const order = isUuid(id) ? await deps.orders.findById(id) : null;
    if (!order) throw new HttpError(404, 'order_not_found');
    return order;
  }

  async function sendReceipt(order: Order, res: Response, disposition: string) {
    if (!order.paymentId) throw new HttpError(409, 'receipt_unavailable');
    const pdf = await buildReceipt(order);
    res
      .set('Content-Type', 'application/pdf')
      .set('Content-Disposition', `${disposition}; filename="${receiptNumber(order)}.pdf"`)
      .set('Cache-Control', 'private, no-store')
      .send(pdf);
  }

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      await deps.orders.ping();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  /**
   * Checkout saga: snapshot the cart (server-side prices) -> check availability
   * -> persist PENDING order -> charge -> PAID / PAYMENT_FAILED -> reserve
   * stock -> clear cart -> notify. Notification and stock reservation are
   * best-effort and never fail a paid order.
   */
  app.post('/orders', ...user, async (req, res) => {
    const { card, shippingAddress } = checkoutSchema.parse(req.body);
    const userId = res.locals.userId as string;

    const cart = await deps.downstream.getCart(userId, req);
    if (cart.items.length === 0) throw new HttpError(400, 'cart_empty');
    const unavailable = cart.items.filter((i) => i.available === false);
    if (unavailable.length) {
      throw new HttpError(409, 'items_unavailable', unavailable.map((i) => ({ productId: i.productId, name: i.name })));
    }

    const items: OrderItem[] = cart.items.map((i) => ({
      productId: i.productId,
      sku: i.sku ?? '',
      name: i.name,
      unitPriceCents: i.unitPriceCents,
      originalUnitPriceCents: i.originalUnitPriceCents ?? i.unitPriceCents,
      discountPercent: i.discountPercent ?? 0,
      quantity: i.quantity,
    }));
    const totalCents = items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);
    const subtotalCents = items.reduce((sum, i) => sum + i.originalUnitPriceCents * i.quantity, 0);
    const pending = await deps.orders.createPending({
      id: randomUUID(),
      userId,
      totalCents,
      subtotalCents,
      discountCents: subtotalCents - totalCents,
      shippingCents: 0,
      customerEmail: (res.locals.userEmail as string) || '',
      customerName: headerName(req.get('x-user-name')) || shippingAddress?.fullName || card.name,
      shippingAddress: shippingAddress ?? null,
      items,
    });

    const payment = await deps.downstream.charge({ orderRef: pending.id, amountCents: totalCents, card }, req);
    if (payment.status !== 'approved') {
      const failed = await deps.orders.markFailed(pending.id, payment.reason ?? 'declined');
      ordersCreated.inc({ status: 'payment_failed' });
      req.log.info({ orderId: failed.id, reason: failed.failureReason }, 'payment declined');
      res.status(402).json({ error: 'payment_declined', reason: failed.failureReason, order: failed });
      return;
    }

    const paid = await deps.orders.markPaid(pending.id, {
      paymentId: payment.id,
      last4: payment.last4 ?? card.number.replace(/\D/g, '').slice(-4),
      brand: cardBrand(card.number),
    });
    ordersCreated.inc({ status: 'paid' });
    req.log.info({ orderId: paid.id, totalCents }, 'order paid');

    await deps.downstream
      .reserveStock(items.map((i) => ({ productId: i.productId, quantity: i.quantity })), req)
      .catch((err: unknown) => req.log.warn({ err }, 'could not reserve stock'));
    await deps.downstream.clearCart(userId, req).catch((err: unknown) => req.log.warn({ err }, 'could not clear cart'));
    notify('order_confirmation', paid, req);

    res.status(201).json({ order: paid });
  });

  app.get('/orders', ...user, async (_req, res) => {
    res.json({ items: await deps.orders.listByUser(res.locals.userId as string) });
  });

  app.get('/orders/:id', ...user, async (req, res) => {
    res.json({ order: await ownOrder(req, res) });
  });

  app.get('/orders/:id/receipt', ...user, async (req, res) => {
    await sendReceipt(await ownOrder(req, res), res, req.query.download === '1' ? 'attachment' : 'inline');
  });

  app.post('/orders/:id/cancel', ...user, async (req, res) => {
    const order = await ownOrder(req, res);
    if (!CUSTOMER_CANCELLABLE.includes(order.status)) throw new HttpError(409, 'order_not_cancellable');
    const cancelled = await deps.orders.setStatus(order.id, {
      status: 'CANCELLED',
      note: 'Cancelled by the customer. A full refund has been issued.',
      actor: 'customer',
    });
    statusChanges.inc({ status: 'CANCELLED', actor: 'customer' });
    notify('order_status', cancelled, req, cancelled.events.at(-1)?.note);
    res.json({ order: cancelled });
  });

  // ------------------------------------------------------------ admin
  app.get('/admin/orders', ...admin, async (req, res) => {
    const q = searchSchema.parse(req.query);
    const page = await deps.orders.search({
      status: q.status,
      q: q.q || undefined,
      userId: q.userId,
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    });
    res.json({ ...page, page: q.page, pageSize: q.pageSize });
  });

  app.get('/admin/stats', ...admin, async (_req, res) => {
    const at = now();
    const orders = await deps.orders.since(new Date(at.getTime() - 30 * 86_400_000));
    res.json(computeStats(orders, at));
  });

  app.get('/admin/orders/:id', ...admin, async (req, res) => {
    const order = await anyOrder(req);
    res.json({ order, nextStatuses: ORDER_STATUSES.filter((s) => canTransition(order.status, s)) });
  });

  app.get('/admin/orders/:id/receipt', ...admin, async (req, res) => {
    await sendReceipt(await anyOrder(req), res, req.query.download === '1' ? 'attachment' : 'inline');
  });

  app.patch('/admin/orders/:id/status', ...admin, async (req, res) => {
    const order = await anyOrder(req);
    const body = statusSchema.parse(req.body);
    if (!canTransition(order.status, body.status)) {
      throw new HttpError(409, 'invalid_transition', { from: order.status, to: body.status });
    }
    const updated = await deps.orders.setStatus(order.id, {
      status: body.status,
      note: body.note,
      actor: `admin:${(res.locals.userEmail as string) || 'unknown'}`,
      ...(body.trackingNumber !== undefined ? { trackingNumber: body.trackingNumber } : {}),
    });
    statusChanges.inc({ status: body.status, actor: 'admin' });
    req.log.info({ orderId: order.id, from: order.status, to: body.status }, 'order status changed');
    notify('order_status', updated, req, body.note);
    res.json({ order: updated, nextStatuses: ORDER_STATUSES.filter((s) => canTransition(updated.status, s)) });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

export { notificationOrder };
