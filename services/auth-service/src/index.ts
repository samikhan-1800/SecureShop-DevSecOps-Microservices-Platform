import { PrismaClient } from '@prisma/client';
import { createApp } from './app';
import { requiredEnv, start } from './lib/server';
import { prismaUserRepository } from './repository';

const prisma = new PrismaClient();

const app = createApp({
  users: prismaUserRepository(prisma),
  jwtSecret: requiredEnv('JWT_SECRET'),
  internalToken: requiredEnv('INTERNAL_TOKEN'),
});

start(app, Number(process.env.PORT ?? 3001), () => prisma.$disconnect());
