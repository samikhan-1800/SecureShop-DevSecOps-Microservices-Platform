import { Prisma, type PrismaClient } from '@prisma/client';
import type { Address, Role, User, UserRepository } from './app';
import { HttpError } from './lib/http';

type UserRow = Prisma.UserGetPayload<object>;
type AddressRow = Prisma.AddressGetPayload<object>;

const toUser = (u: UserRow): User => ({ ...u, role: u.role as Role });
const toAddress = (a: AddressRow): Address => ({ ...a });

export function prismaUserRepository(prisma: PrismaClient): UserRepository {
  return {
    findByEmail: async (email) => {
      const row = await prisma.user.findUnique({ where: { email } });
      return row ? toUser(row) : null;
    },
    findById: async (id) => {
      const row = await prisma.user.findUnique({ where: { id } });
      return row ? toUser(row) : null;
    },
    async create(data) {
      try {
        return toUser(await prisma.user.create({ data }));
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new HttpError(409, 'email_taken');
        }
        throw err;
      }
    },
    update: async (id, data) => toUser(await prisma.user.update({ where: { id }, data })),
    async list({ q, role, skip, take }) {
      const where: Prisma.UserWhereInput = {
        ...(role ? { role } : {}),
        ...(q
          ? {
              OR: [
                { email: { contains: q, mode: 'insensitive' } },
                { name: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [rows, total] = await prisma.$transaction([
        prisma.user.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take,
          include: { _count: { select: { addresses: true } } },
        }),
        prisma.user.count({ where }),
      ]);
      return {
        items: rows.map(({ _count, ...u }) => ({ ...toUser(u), addressCount: _count.addresses })),
        total,
      };
    },
    countSince: (since) => prisma.user.count({ where: { createdAt: { gte: since } } }),
    addresses: {
      list: async (userId) =>
        (
          await prisma.address.findMany({ where: { userId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] })
        ).map(toAddress),
      find: async (userId, id) => {
        const row = await prisma.address.findFirst({ where: { id, userId } });
        return row ? toAddress(row) : null;
      },
      async save(userId, data, id) {
        const fields = {
          label: data.label,
          fullName: data.fullName,
          phone: data.phone,
          line1: data.line1,
          line2: data.line2 ?? null,
          city: data.city,
          state: data.state,
          postalCode: data.postalCode,
          country: data.country,
          isDefault: data.isDefault,
        };
        return prisma.$transaction(async (tx) => {
          if (data.isDefault) {
            await tx.address.updateMany({ where: { userId, isDefault: true, ...(id ? { NOT: { id } } : {}) }, data: { isDefault: false } });
          }
          const row = id
            ? await tx.address.update({ where: { id }, data: fields })
            : await tx.address.create({ data: { ...fields, userId } });
          return toAddress(row);
        });
      },
      async remove(userId, id) {
        await prisma.address.deleteMany({ where: { id, userId } });
      },
    },
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}

/** Welcome e-mail through notification-service (best effort). */
export function httpWelcomeNotifier(notificationUrl: string, internalToken: string) {
  return async (user: { id: string; email: string; name: string }, req: { id?: unknown }) => {
    const res = await fetch(`${notificationUrl}/notifications`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-token': internalToken,
        ...(req.id !== undefined ? { 'x-request-id': String(req.id) } : {}),
      },
      body: JSON.stringify({ type: 'welcome', userId: user.id, email: user.email, name: user.name }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`notification-service responded ${res.status}`);
  };
}
