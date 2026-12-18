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
    cartUrl: process.env.CART_SERVICE_URL ?? 'http://cart-service',
    paymentUrl: process.env.PAYMENT_SERVICE_URL ?? 'http://payment-service',
    productUrl: process.env.PRODUCT_SERVICE_URL ?? 'http://product-service',
    notificationUrl: process.env.NOTIFICATION_SERVICE_URL ?? 'http://notification-service',
    internalToken,
  }),
});

start(app, Number(process.env.PORT ?? 3004), () => prisma.$disconnect());
