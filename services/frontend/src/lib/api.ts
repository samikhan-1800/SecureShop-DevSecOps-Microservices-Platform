import type { Cart, Order, PlatformHealth, Product, User } from './types';
import type { CardForm } from './card';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly body: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/**
 * Same-origin calls to /api (routed by the Ingress to the api-gateway). The
 * session lives in an HttpOnly cookie the browser sends automatically - no
 * token is ever stored in JavaScript-readable storage.
 */
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, String(body.error ?? 'request_failed'), body);
  return body as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const api = {
  products(params: { q?: string; category?: string } = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
    return call<{ items: Product[] }>(`/products?${qs}`).then((r) => r.items);
  },
  product: (id: string) => call<Product>(`/products/${encodeURIComponent(id)}`),
  categories: () => call<{ items: { name: string; count: number }[] }>('/products/categories').then((r) => r.items),

  me: () => call<{ user: User }>('/auth/me').then((r) => r.user),
  login: (email: string, password: string) => call<{ user: User }>('/auth/login', json('POST', { email, password })).then((r) => r.user),
  signup: (name: string, email: string, password: string) =>
    call<{ user: User }>('/auth/signup', json('POST', { name, email, password })).then((r) => r.user),
  logout: () => call<void>('/auth/logout', json('POST')),

  cart: () => call<Cart>('/cart'),
  addToCart: (productId: string, quantity = 1) => call<Cart>('/cart/items', json('POST', { productId, quantity })),
  setQuantity: (productId: string, quantity: number) => call<Cart>(`/cart/items/${productId}`, json('PUT', { quantity })),
  removeItem: (productId: string) => call<Cart>(`/cart/items/${productId}`, json('DELETE')),

  placeOrder: (card: CardForm) => call<{ order: Order }>('/orders', json('POST', { card })).then((r) => r.order),
  orders: () => call<{ items: Order[] }>('/orders').then((r) => r.items),

  /** Health answers 503 with a body when degraded - still useful to display. */
  async health(): Promise<PlatformHealth> {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      return (await res.json()) as PlatformHealth;
    } catch {
      return { status: 'unreachable', services: {} };
    }
  },
};
