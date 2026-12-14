import type { Prisma, PrismaClient } from '@prisma/client';
import type { Product, ProductRepository } from './app';

type Row = Prisma.ProductGetPayload<object>;

const toProduct = (p: Row): Product => ({
  id: p.id,
  sku: p.sku,
  name: p.name,
  description: p.description,
  priceCents: p.priceCents,
  category: p.category,
  stock: p.stock,
  accent: p.accent,
  rating: p.rating,
});

export function prismaProductRepository(prisma: PrismaClient): ProductRepository {
  return {
    async list({ q, category, ids, limit }) {
      const rows = await prisma.product.findMany({
        where: {
          ...(ids ? { id: { in: ids } } : {}),
          ...(category ? { category: { equals: category, mode: 'insensitive' } } : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { description: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
        take: limit,
      });
      return rows.map(toProduct);
    },
    async findById(id) {
      const row = await prisma.product.findUnique({ where: { id } });
      return row ? toProduct(row) : null;
    },
    async categories() {
      const groups = await prisma.product.groupBy({
        by: ['category'],
        _count: { _all: true },
        orderBy: { category: 'asc' },
      });
      return groups.map((g) => ({ name: g.category, count: g._count._all }));
    },
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}
