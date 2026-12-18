import { Prisma, type PrismaClient } from '@prisma/client';
import type { ProductRecord, ProductRepository, ProductStatus } from './app';
import { HttpError } from './lib/http';

type Row = Prisma.ProductGetPayload<object>;

const toRecord = (p: Row): ProductRecord => ({
  id: p.id,
  sku: p.sku,
  name: p.name,
  description: p.description,
  priceCents: p.priceCents,
  category: p.category,
  stock: p.stock,
  accent: p.accent,
  rating: p.rating,
  status: p.status as ProductStatus,
  discountPercent: p.discountPercent,
  imageKey: p.imageKey,
  updatedAt: p.updatedAt,
});

function duplicateSku(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    throw new HttpError(409, 'sku_taken');
  }
  throw err;
}

export function prismaProductRepository(prisma: PrismaClient): ProductRepository {
  return {
    async list({ q, category, ids, status, includeArchived, limit }) {
      const rows = await prisma.product.findMany({
        where: {
          ...(ids ? { id: { in: ids } } : {}),
          ...(status ? { status } : includeArchived ? {} : { status: { not: 'ARCHIVED' } }),
          ...(category ? { category: { equals: category, mode: 'insensitive' } } : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { description: { contains: q, mode: 'insensitive' } },
                  { sku: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
        take: limit,
      });
      return rows.map(toRecord);
    },
    async findById(id) {
      const row = await prisma.product.findUnique({ where: { id } });
      return row ? toRecord(row) : null;
    },
    async categories() {
      const groups = await prisma.product.groupBy({
        by: ['category'],
        where: { status: { not: 'ARCHIVED' } },
        _count: { _all: true },
        orderBy: { category: 'asc' },
      });
      return groups.map((g) => ({ name: g.category, count: g._count._all }));
    },
    async create(data) {
      try {
        return toRecord(await prisma.product.create({ data }));
      } catch (err) {
        return duplicateSku(err);
      }
    },
    async update(id, data) {
      try {
        return toRecord(await prisma.product.update({ where: { id }, data }));
      } catch (err) {
        return duplicateSku(err);
      }
    },
    async decrementStock(id, quantity) {
      // Conditional UPDATE: concurrent checkouts can never oversell.
      const result = await prisma.product.updateMany({
        where: { id, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      });
      if (result.count === 0) return null;
      const row = await prisma.product.findUnique({ where: { id }, select: { stock: true } });
      return row?.stock ?? null;
    },
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}
