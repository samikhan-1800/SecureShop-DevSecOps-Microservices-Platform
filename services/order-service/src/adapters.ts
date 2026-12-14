import type { PrismaClient } from '@prisma/client';
import type { Request } from 'express';
import type { CartSnapshot, Downstream, Order, OrderRepository } from './app';
import { HttpError, internalHeaders } from './lib/http';

const include = { items: { orderBy: { name: 'asc' as const } } };

type OrderRow = NonNullable<Awaited<ReturnType<PrismaClient['order']['findUnique']>>> & {
  items: { productId: string; name: string; unitPriceCents: number; quantity: number }[];
};

const toOrder = (o: OrderRow): Order => ({
  id: o.id,
  userId: o.userId,
  status: o.status as Order['status'],
  totalCents: o.totalCents,
  paymentId: o.paymentId,
  failureReason: o.failureReason,
  createdAt: o.createdAt,
  items: o.items.map((i) => ({
    productId: i.productId,
    name: i.name,
    unitPriceCents: i.unitPriceCents,
    quantity: i.quantity,
  })),
});

export function prismaOrderRepository(prisma: PrismaClient): OrderRepository {
  return {
    async createPending({ id, userId, totalCents, items }) {
      const row = await prisma.order.create({
        data: { id, userId, totalCents, status: 'PENDING', items: { create: items } },
        include,
      });
      return toOrder(row);
    },
    async markPaid(id, paymentId) {
      return toOrder(await prisma.order.update({ where: { id }, data: { status: 'PAID', paymentId }, include }));
    },
    async markFailed(id, reason) {
      return toOrder(
        await prisma.order.update({ where: { id }, data: { status: 'PAYMENT_FAILED', failureReason: reason }, include }),
      );
    },
    async listByUser(userId) {
      const rows = await prisma.order.findMany({ where: { userId }, include, orderBy: { createdAt: 'desc' }, take: 50 });
      return rows.map(toOrder);
    },
    async findById(id) {
      const row = await prisma.order.findUnique({ where: { id }, include });
      return row ? toOrder(row) : null;
    },
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}

interface DownstreamConfig {
  cartUrl: string;
  paymentUrl: string;
  notificationUrl: string;
  internalToken: string;
}

async function call<T>(url: string, init: RequestInit, what: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
  } catch {
    throw new HttpError(503, `${what}_unavailable`);
  }
  if (!res.ok && res.status !== 402) throw new HttpError(502, `${what}_error`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function httpDownstream(cfg: DownstreamConfig): Downstream {
  const headers = (userId: string | null, req: Request) => ({
    ...internalHeaders(cfg.internalToken, req),
    ...(userId ? { 'x-user-id': userId } : {}),
  });
  return {
    getCart: (userId, req) => call<CartSnapshot>(`${cfg.cartUrl}/cart`, { headers: headers(userId, req) }, 'cart'),
    async clearCart(userId, req) {
      await call(`${cfg.cartUrl}/cart`, { method: 'DELETE', headers: headers(userId, req) }, 'cart');
    },
    charge: (input, req) =>
      call(`${cfg.paymentUrl}/payments`, { method: 'POST', headers: headers(null, req), body: JSON.stringify(input) }, 'payment'),
    async notify(input, req) {
      await call(
        `${cfg.notificationUrl}/notifications`,
        {
          method: 'POST',
          headers: headers(null, req),
          body: JSON.stringify({
            type: 'order_confirmation',
            userId: input.userId,
            email: input.email || undefined,
            data: { orderId: input.orderId, totalCents: input.totalCents, itemCount: input.itemCount },
          }),
        },
        'notification',
      );
    },
  };
}
