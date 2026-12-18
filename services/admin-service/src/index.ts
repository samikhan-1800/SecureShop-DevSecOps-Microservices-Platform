import { createApp } from './app';
import { requiredEnv, start } from './lib/server';

const svc = (name: string, fallback: string) => process.env[name] ?? fallback;

const app = createApp({
  services: {
    auth: svc('AUTH_SERVICE_URL', 'http://auth-service'),
    product: svc('PRODUCT_SERVICE_URL', 'http://product-service'),
    cart: svc('CART_SERVICE_URL', 'http://cart-service'),
    order: svc('ORDER_SERVICE_URL', 'http://order-service'),
    payment: svc('PAYMENT_SERVICE_URL', 'http://payment-service'),
    notification: svc('NOTIFICATION_SERVICE_URL', 'http://notification-service'),
  },
  jwtSecret: requiredEnv('JWT_SECRET'),
  internalToken: requiredEnv('INTERNAL_TOKEN'),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  version: process.env.APP_VERSION ?? 'dev',
  storefrontUrl: process.env.STOREFRONT_URL || undefined,
});

start(app, Number(process.env.PORT ?? 8090));
