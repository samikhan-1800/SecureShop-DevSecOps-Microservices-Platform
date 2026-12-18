import { PrismaClient } from '@prisma/client';
import { createApp } from './app';
import { requiredEnv, start } from './lib/server';
import { httpWelcomeNotifier, prismaUserRepository } from './repository';

const prisma = new PrismaClient();
const internalToken = requiredEnv('INTERNAL_TOKEN');

const app = createApp({
  users: prismaUserRepository(prisma),
  jwtSecret: requiredEnv('JWT_SECRET'),
  internalToken,
  notifyWelcome: httpWelcomeNotifier(process.env.NOTIFICATION_SERVICE_URL ?? 'http://notification-service', internalToken),
});

start(app, Number(process.env.PORT ?? 3001), () => prisma.$disconnect());
