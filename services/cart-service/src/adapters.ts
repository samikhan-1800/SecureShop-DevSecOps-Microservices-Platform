import type { Request } from 'express';
import type Redis from 'ioredis';
import { MAX_QTY, type CartStore, type CatalogProduct, type ProductCatalog } from './app';

const TTL_SECONDS = 7 * 24 * 60 * 60;
const key = (userId: string) => `cart:${userId}`;

/** Redis hash per user (field = productId, value = quantity), 7-day sliding TTL. */
export function redisCartStore(redis: Redis): CartStore {
  return {
    async get(userId) {
      const raw = await redis.hgetall(key(userId));
      return Object.fromEntries(Object.entries(raw).map(([id, qty]) => [id, Number(qty)]));
    },
    async add(userId, productId, quantity) {
      const next = await redis.hincrby(key(userId), productId, quantity);
      const capped = Math.min(next, MAX_QTY);
      if (capped !== next) await redis.hset(key(userId), productId, capped);
      await redis.expire(key(userId), TTL_SECONDS);
      return capped;
    },
    async set(userId, productId, quantity) {
      await redis.hset(key(userId), productId, quantity);
      await redis.expire(key(userId), TTL_SECONDS);
    },
    async remove(userId, productId) {
      await redis.hdel(key(userId), productId);
    },
    async clear(userId) {
      await redis.del(key(userId));
    },
    async ping() {
      await redis.ping();
    },
  };
}

/** Reads products from product-service over the cluster network. */
export function httpProductCatalog(baseUrl: string): ProductCatalog {
  return {
    async getMany(ids: string[], req?: Request): Promise<CatalogProduct[]> {
      const url = `${baseUrl}/products?limit=50&ids=${encodeURIComponent(ids.join(','))}`;
      const res = await fetch(url, {
        headers: req?.id !== undefined ? { 'x-request-id': String(req.id) } : {},
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) throw new Error(`product-service responded ${res.status}`);
      const body = (await res.json()) as { items: CatalogProduct[] };
      return body.items;
    },
  };
}
