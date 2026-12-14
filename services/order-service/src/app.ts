import { randomUUID } from 'node:crypto';
import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import client from 'prom-client';
import { z } from 'zod';
import { errorHandler, HttpError, isUuid, notFound, requireUser } from './lib/http';
import { instrument, registry } from './lib/observability';

export interface OrderItem {
  productId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
}

export interface Order {
  id: string;
  userId: string;
  status: 'PENDING' | 'PAID' | 'PAYMENT_FAILED';
  totalCents: number;
  paymentId: string | null;
  failureReason: string | null;
  createdAt: Date;
  items: OrderItem[];
}

export interface OrderRepository {
  createPending(input: { id: string; userId: string; totalCents: number; items: OrderItem[] }): Promise<Order>;
  markPaid(id: string, paymentId: string): Promise<Order>;
  markFailed(id: string, reason: string): Promise<Order>;
  listByUser(userId: string): Promise<Order[]>;
  findById(id: string): Promise<Order | null>;
  ping(): Promise<void>;
}

export interface CartSnapshot {
  items: { productId: string; name: string; unitPriceCents: number; quantity: number }[];
  totalCents: number;
}

export interface Card {
  number: string;
  expiry: string;
  cvc: string;
  name: string;
}

export interface Downstream {
  getCart(userId: string, req: Request): Promise<CartSnapshot>;
  clearCart(userId: string, req: Request): Promise<void>;
  charge(input: { orderRef: string; amountCents: number; card: Card }, req: Request): Promise<{
    id: string;
    status: 'approved' | 'declined';
    reason?: string;
  }>;
  notify(input: { userId: string; email: string; orderId: string; totalCents: number; itemCount: number }, req: Request): Promise<void>;
}

const ordersCreated = new client.Counter({
  name: 'orders_created_total',
  help: 'Orders by final status',
  labelNames: ['status'] as const,
  registers: [registry],
});

const checkoutSchema = z.object({
  card: z.object({
    number: z.string().trim().min(12).max(23),
    expiry: z.string().trim().regex(/^\d{2}\/\d{2}$/, 'expiry must be MM/YY'),
    cvc: z.string().trim().regex(/^\d{3,4}$/, 'cvc must be 3-4 digits'),
    name: z.string().trim().min(1).max(80),
  }),
});

export function createApp(deps: { orders: OrderRepository; downstream: Downstream; internalToken: string }): Express {
  const app = express();
  instrument(app);
  app.use(helmet());
  app.use(express.json({ limit: '8kb' }));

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

  const user = requireUser(deps.internalToken);

  /**
   * Checkout saga: snapshot the cart (server-side prices) -> persist PENDING
   * order -> charge -> PAID / PAYMENT_FAILED -> clear cart -> notify.
   * Notification is best-effort and never fails the order.
   */
  app.post('/orders', ...user, async (req, res) => {
    const { card } = checkoutSchema.parse(req.body);
    const userId = res.locals.userId as string;

    const cart = await deps.downstream.getCart(userId, req);
    if (cart.items.length === 0) throw new HttpError(400, 'cart_empty');

    const items: OrderItem[] = cart.items.map((i) => ({
      productId: i.productId,
      name: i.name,
      unitPriceCents: i.unitPriceCents,
      quantity: i.quantity,
    }));
    const totalCents = items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);
    const pending = await deps.orders.createPending({ id: randomUUID(), userId, totalCents, items });

    const payment = await deps.downstream.charge({ orderRef: pending.id, amountCents: totalCents, card }, req);
    if (payment.status !== 'approved') {
      const failed = await deps.orders.markFailed(pending.id, payment.reason ?? 'declined');
      ordersCreated.inc({ status: 'payment_failed' });
      req.log.info({ orderId: failed.id, reason: failed.failureReason }, 'payment declined');
      res.status(402).json({ error: 'payment_declined', reason: failed.failureReason, order: failed });
      return;
    }

    const paid = await deps.orders.markPaid(pending.id, payment.id);
    ordersCreated.inc({ status: 'paid' });
    req.log.info({ orderId: paid.id, totalCents }, 'order paid');

    await deps.downstream.clearCart(userId, req).catch((err: unknown) => req.log.warn({ err }, 'could not clear cart'));
    deps.downstream
      .notify(
        {
          userId,
          email: (res.locals.userEmail as string) || '',
          orderId: paid.id,
          totalCents,
          itemCount: items.reduce((n, i) => n + i.quantity, 0),
        },
        req,
      )
      .catch((err: unknown) => req.log.warn({ err }, 'notification failed'));

    res.status(201).json({ order: paid });
  });

  app.get('/orders', ...user, async (_req, res) => {
    res.json({ items: await deps.orders.listByUser(res.locals.userId as string) });
  });

  app.get('/orders/:id', ...user, async (req, res) => {
    const id = String(req.params.id);
    const order = isUuid(id) ? await deps.orders.findById(id) : null;
    // Someone else's order is reported as "not found", never "forbidden".
    if (!order || order.userId !== res.locals.userId) throw new HttpError(404, 'order_not_found');
    res.json({ order });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
