import { PrismaClient } from '@prisma/client';
import { httpDownstream, prismaOrderRepository } from './adapters';
import { createApp } from './app';
import { requiredEnv, start } from './lib/server';

const prisma = new PrismaClient();
const internalToken = requiredEnv('INTERNAL_TOKEN');

const app = createApp({
  orders: prismaOrderRepository(prisma),
  internalToken,
  downstream: httpDownstream({
    cartUrl: requiredEnv('CART_SERVICE_URL'),
    paymentUrl: requiredEnv('PAYMENT_SERVICE_URL'),
    productUrl: requiredEnv('PRODUCT_SERVICE_URL'),
    notificationUrl: requiredEnv('NOTIFICATION_SERVICE_URL'),
    internalToken,
  }),
});

start(app, Number(process.env.PORT ?? 3004), () => prisma.$disconnect());
