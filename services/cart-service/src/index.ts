import Redis from 'ioredis';
import { httpProductCatalog, redisCartStore } from './adapters';
import { createApp } from './app';
import { logger } from './lib/observability';
import { requiredEnv, start } from './lib/server';

const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'redis',
  port: Number(process.env.REDIS_PORT ?? 6379),
  password: requiredEnv('REDIS_PASSWORD'),
  maxRetriesPerRequest: 2,
  enableOfflineQueue: false,
  lazyConnect: false,
});
redis.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));

const app = createApp({
  store: redisCartStore(redis),
  catalog: httpProductCatalog(process.env.PRODUCT_SERVICE_URL ?? 'http://product-service'),
  internalToken: requiredEnv('INTERNAL_TOKEN'),
});

start(app, Number(process.env.PORT ?? 3003), async () => {
  await redis.quit();
});
