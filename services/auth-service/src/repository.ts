import { Prisma, type PrismaClient } from '@prisma/client';
import type { UserRepository } from './app';
import { HttpError } from './lib/http';

export function prismaUserRepository(prisma: PrismaClient): UserRepository {
  return {
    findByEmail: (email) => prisma.user.findUnique({ where: { email } }),
    findById: (id) => prisma.user.findUnique({ where: { id } }),
    async create(data) {
      try {
        return await prisma.user.create({ data });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new HttpError(409, 'email_taken');
        }
        throw err;
      }
    },
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}
