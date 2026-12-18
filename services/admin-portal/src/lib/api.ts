import type {
  Address,
  AdminUser,
  Customer,
  EmailStatus,
  Order,
  OrderStatus,
  Overview,
  Page,
  PlatformHealth,
  Product,
  ProductInput,
  ProductStatus,
  ProductSummary,
  Role,
  SentNotification,
} from './types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly body: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** Fired when any call answers 401: the shell sends the admin back to sign-in. */
export const SESSION_EXPIRED_EVENT = 'ss-admin:session-expired';

/**
 * Same-origin calls to /api, which the admin Ingress routes to admin-service.
 * The session is an HttpOnly, SameSite=Strict cookie - never readable by JS.
 */
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: init.body instanceof Blob ? init.headers : { 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, 'network_error');
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me' && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    throw new ApiError(res.status, String(body.error ?? `http_${res.status}`), body);
  }
  return body as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

const qs = (params: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][]).toString();

export const api = {
  login: (email: string, password: string) => call<{ user: AdminUser }>('/auth/login', json('POST', { email, password })).then((r) => r.user),
  logout: () => call<void>('/auth/logout', json('POST')),
  me: () => call<{ user: AdminUser }>('/auth/me').then((r) => r.user),
  config: () => call<{ storefrontUrl: string | null; version: string }>('/admin/config'),
  overview: () => call<Overview>('/admin/overview'),
  async health(): Promise<PlatformHealth> {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      return (await res.json()) as PlatformHealth;
    } catch {
      return { status: 'unreachable', services: {} };
    }
  },

  users: (p: { q?: string; role?: Role; page?: number; pageSize?: number }) =>
    call<Page<Customer & { addressCount: number }>>(`/admin/users?${qs(p)}`),
  user: (id: string) => call<{ user: Customer; addresses: Address[] }>(`/admin/users/${id}`),
  setRole: (id: string, role: Role) => call<{ user: Customer }>(`/admin/users/${id}`, json('PATCH', { role })),

  products: (p: { q?: string; status?: ProductStatus; category?: string }) =>
    call<{ items: Product[]; summary: ProductSummary; media: 's3' | 'disabled' }>(`/admin/products?${qs(p)}`),
  createProduct: (input: ProductInput) => call<Product>('/admin/products', json('POST', input)),
  updateProduct: (id: string, patch: Partial<ProductInput>) => call<Product>(`/admin/products/${id}`, json('PATCH', patch)),
  archiveProduct: (id: string) => call<Product>(`/admin/products/${id}`, json('DELETE')),
  uploadImage: (id: string, image: Blob) =>
    call<Product>(`/admin/products/${id}/image`, { method: 'PUT', body: image, headers: { 'content-type': image.type } }),

  orders: (p: { status?: OrderStatus; q?: string; userId?: string; page?: number; pageSize?: number }) =>
    call<Page<Order>>(`/admin/orders?${qs(p)}`),
  order: (id: string) => call<{ order: Order; nextStatuses: OrderStatus[] }>(`/admin/orders/${id}`),
  setOrderStatus: (id: string, body: { status: OrderStatus; note?: string; trackingNumber?: string }) =>
    call<{ order: Order; nextStatuses?: OrderStatus[] }>(`/admin/orders/${id}/status`, json('PATCH', body)),
  receiptUrl: (id: string, download = false) => `/api/admin/orders/${id}/receipt${download ? '?download=1' : ''}`,

  notifications: (limit = 100) =>
    call<{ items: SentNotification[]; summary: { total: number; emailed: number; failed: number; skipped: number } }>(`/admin/notifications?limit=${limit}`),
  emailStatus: () => call<EmailStatus>('/admin/email/status'),
  verifyEmail: (email: string) => call<{ email: string; result: 'pending' | 'already_exists' }>('/admin/email/verify', json('POST', { email })),
  testEmail: (email: string) => call<{ status: string; error?: string }>('/admin/email/test', json('POST', { email })),
};
