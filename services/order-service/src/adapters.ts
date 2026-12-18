import { Prisma, type PrismaClient } from '@prisma/client';
import type { Request } from 'express';
import type { CartSnapshot, Downstream, OrderRepository } from './app';
import { notificationOrder, type Order, type OrderStatus, type ShippingAddress } from './domain';
import { HttpError, internalHeaders } from './lib/http';

const include = {
  items: { orderBy: { name: 'asc' as const } },
  events: { orderBy: { createdAt: 'asc' as const } },
};

type OrderRow = Prisma.OrderGetPayload<{ include: typeof include }>;

const toOrder = (o: OrderRow): Order => ({
  id: o.id,
  userId: o.userId,
  status: o.status as OrderStatus,
  totalCents: o.totalCents,
  subtotalCents: o.subtotalCents,
  discountCents: o.discountCents,
  shippingCents: o.shippingCents,
  paymentId: o.paymentId,
  paymentLast4: o.paymentLast4,
  paymentBrand: o.paymentBrand,
  failureReason: o.failureReason,
  customerEmail: o.customerEmail,
  customerName: o.customerName,
  shippingAddress: (o.shippingAddress as ShippingAddress | null) ?? null,
  trackingNumber: o.trackingNumber,
  createdAt: o.createdAt,
  updatedAt: o.updatedAt,
  items: o.items.map((i) => ({
    productId: i.productId,
    sku: i.sku,
    name: i.name,
    unitPriceCents: i.unitPriceCents,
    originalUnitPriceCents: i.originalUnitPriceCents,
    discountPercent: i.discountPercent,
    quantity: i.quantity,
  })),
  events: o.events.map((e) => ({ status: e.status as OrderStatus, note: e.note, actor: e.actor, createdAt: e.createdAt })),
});

export function prismaOrderRepository(prisma: PrismaClient): OrderRepository {
  return {
    async createPending(input) {
      const row = await prisma.order.create({
        data: {
          id: input.id,
          userId: input.userId,
          status: 'PENDING',
          totalCents: input.totalCents,
          subtotalCents: input.subtotalCents,
          discountCents: input.discountCents,
          shippingCents: input.shippingCents,
          customerEmail: input.customerEmail,
          customerName: input.customerName,
          shippingAddress: input.shippingAddress ? (input.shippingAddress as unknown as Prisma.InputJsonObject) : Prisma.JsonNull,
          items: { create: input.items },
          events: { create: { status: 'PENDING', actor: 'customer', note: 'Order placed' } },
        },
        include,
      });
      return toOrder(row);
    },
    async markPaid(id, payment) {
      return toOrder(
        await prisma.order.update({
          where: { id },
          data: {
            status: 'PAID',
            paymentId: payment.paymentId,
            paymentLast4: payment.last4,
            paymentBrand: payment.brand,
            events: { create: { status: 'PAID', actor: 'system', note: 'Payment approved' } },
          },
          include,
        }),
      );
    },
    async markFailed(id, reason) {
      return toOrder(
        await prisma.order.update({
          where: { id },
          data: {
            status: 'PAYMENT_FAILED',
            failureReason: reason,
            events: { create: { status: 'PAYMENT_FAILED', actor: 'system', note: reason } },
          },
          include,
        }),
      );
    },
    async setStatus(id, change) {
      return toOrder(
        await prisma.order.update({
          where: { id },
          data: {
            status: change.status,
            ...(change.trackingNumber !== undefined ? { trackingNumber: change.trackingNumber } : {}),
            events: { create: { status: change.status, actor: change.actor, note: change.note } },
          },
          include,
        }),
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
    async search({ status, q, userId, skip, take }) {
      const or: Prisma.OrderWhereInput[] = [];
      if (q) {
        or.push({ customerEmail: { contains: q, mode: 'insensitive' } }, { customerName: { contains: q, mode: 'insensitive' } });
        // Short order ids (#0B8E4F1A) are printed on receipts: match on the id prefix.
        if (/^#?[0-9a-f-]{4,36}$/i.test(q)) {
          const prefix = `${q.replace('#', '').toLowerCase()}%`;
          const ids = await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "orders" WHERE "id"::text LIKE ${prefix} LIMIT 50`;
          if (ids.length) or.push({ id: { in: ids.map((r) => r.id) } });
        }
      }
      const where: Prisma.OrderWhereInput = {
        ...(status ? { status } : {}),
        ...(userId ? { userId } : {}),
        ...(or.length ? { OR: or } : {}),
      };
      const [rows, total] = await prisma.$transaction([
        prisma.order.findMany({ where, include, orderBy: { createdAt: 'desc' }, skip, take }),
        prisma.order.count({ where }),
      ]);
      return { items: rows.map(toOrder), total };
    },
    async since(since) {
      const rows = await prisma.order.findMany({ where: { createdAt: { gte: since } }, include, orderBy: { createdAt: 'desc' }, take: 5000 });
      return rows.map(toOrder);
    },
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}

interface DownstreamConfig {
  cartUrl: string;
  paymentUrl: string;
  productUrl: string;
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
    async reserveStock(items, req) {
      await call(
        `${cfg.productUrl}/internal/stock/decrement`,
        { method: 'POST', headers: headers(null, req), body: JSON.stringify({ items }) },
        'product',
      );
    },
    async notify(type, order, req, note) {
      if (!order.customerEmail) return;
      await call(
        `${cfg.notificationUrl}/notifications`,
        {
          method: 'POST',
          headers: headers(null, req),
          body: JSON.stringify({
            type,
            userId: order.userId,
            email: order.customerEmail,
            name: order.customerName,
            note: note ?? undefined,
            order: notificationOrder(order),
          }),
        },
        'notification',
      );
    },
  };
}
