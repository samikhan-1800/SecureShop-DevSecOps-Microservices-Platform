/** Pure presentation helpers for the console (unit-tested). */
import type { OrderStatus, ProductInput, ProductStatus } from './types';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const compactUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });

export const money = (cents: number) => usd.format(cents / 100);
export const moneyCompact = (cents: number) => (cents >= 100_000_00 ? compactUsd.format(cents / 100) : usd.format(cents / 100));

export function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function receiptNumber(order: { id: string; createdAt: string }): string {
  const d = new Date(order.createdAt);
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `SS-${ymd}-${shortId(order.id)}`;
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function dateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then the date. */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const s = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.round(s / 86_400)} d ago`;
  return dateOnly(iso);
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: 'Awaiting payment',
  PAID: 'Paid',
  PAYMENT_FAILED: 'Payment failed',
  PROCESSING: 'Processing',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'brand';

export const ORDER_STATUS_TONE: Record<OrderStatus, Tone> = {
  PENDING: 'warn',
  PAID: 'brand',
  PAYMENT_FAILED: 'bad',
  PROCESSING: 'info',
  SHIPPED: 'info',
  DELIVERED: 'ok',
  CANCELLED: 'muted',
  REFUNDED: 'muted',
};

/** What the customer is told when the admin moves an order to this status. */
export const STATUS_EMAIL_HINT: Partial<Record<OrderStatus, string>> = {
  PROCESSING: 'Customer is told their order is being packed.',
  SHIPPED: 'Customer gets the tracking number (if given) by e-mail.',
  DELIVERED: 'Customer is told the parcel has been delivered.',
  CANCELLED: 'Customer is told the order was cancelled and the charge reversed.',
  REFUNDED: 'Customer is told a refund is on its way.',
};

export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  ACTIVE: 'Active',
  OUT_OF_STOCK: 'Out of stock',
  ARCHIVED: 'Archived',
};

export const PRODUCT_STATUS_TONE: Record<ProductStatus, Tone> = {
  ACTIVE: 'ok',
  OUT_OF_STOCK: 'warn',
  ARCHIVED: 'muted',
};

/** Stock health for the catalogue table. */
export function stockLevel(stock: number, status: ProductStatus): { label: string; tone: Tone } {
  if (status === 'ARCHIVED') return { label: 'Hidden from shop', tone: 'muted' };
  if (status === 'OUT_OF_STOCK' || stock === 0) return { label: 'Out of stock', tone: 'bad' };
  if (stock <= 10) return { label: `Low · ${stock} left`, tone: 'warn' };
  return { label: `${stock} in stock`, tone: 'ok' };
}

export function finalPrice(priceCents: number, discountPercent: number): number {
  return Math.round((priceCents * (100 - discountPercent)) / 100);
}

/** "$12.34" / "12.34" / "12" -> cents, or null when not a valid positive amount. */
export function parseMoney(input: string): number | null {
  const clean = input.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const cents = Math.round(Number(clean) * 100);
  return cents > 0 ? cents : null;
}

export interface ProductDraft {
  sku: string;
  name: string;
  description: string;
  price: string;
  category: string;
  stock: string;
  accent: string;
  rating: string;
  status: ProductStatus;
  discountPercent: string;
}

export const emptyDraft = (): ProductDraft => ({
  sku: '',
  name: '',
  description: '',
  price: '',
  category: '',
  stock: '0',
  accent: '#13254d',
  rating: '4.5',
  status: 'ACTIVE',
  discountPercent: '0',
});

export function draftFrom(p: ProductInput): ProductDraft {
  return {
    sku: p.sku,
    name: p.name,
    description: p.description,
    price: (p.priceCents / 100).toFixed(2),
    category: p.category,
    stock: String(p.stock),
    accent: p.accent,
    rating: String(p.rating),
    status: p.status,
    discountPercent: String(p.discountPercent),
  };
}

const isInt = (v: string) => /^\d+$/.test(v.trim());

/** Client-side validation mirroring product-service's schema. */
export function validateDraft(d: ProductDraft): { value: ProductInput | null; errors: Partial<Record<keyof ProductDraft, string>> } {
  const errors: Partial<Record<keyof ProductDraft, string>> = {};
  const sku = d.sku.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{2,31}$/.test(sku)) errors.sku = '3–32 letters, digits or dashes';
  if (d.name.trim().length < 2 || d.name.trim().length > 100) errors.name = '2–100 characters';
  if (d.description.trim().length < 5 || d.description.trim().length > 1000) errors.description = '5–1000 characters';
  const priceCents = parseMoney(d.price);
  if (priceCents === null || priceCents > 10_000_000) errors.price = 'Enter a price such as 49.99';
  if (d.category.trim().length < 2 || d.category.trim().length > 40) errors.category = '2–40 characters';
  if (!isInt(d.stock) || Number(d.stock) > 1_000_000) errors.stock = 'Whole number, 0 or more';
  if (!/^#[0-9a-fA-F]{6}$/.test(d.accent)) errors.accent = 'Hex colour, e.g. #13254d';
  const rating = Number(d.rating);
  if (d.rating.trim() === '' || Number.isNaN(rating) || rating < 0 || rating > 5) errors.rating = '0 to 5';
  if (!isInt(d.discountPercent) || Number(d.discountPercent) > 90) errors.discountPercent = '0 to 90 %';
  if (Object.keys(errors).length) return { value: null, errors };
  return {
    value: {
      sku,
      name: d.name.trim(),
      description: d.description.trim(),
      priceCents: priceCents as number,
      category: d.category.trim(),
      stock: Number(d.stock),
      accent: d.accent,
      rating: Math.round(rating * 10) / 10,
      status: d.status,
      discountPercent: Number(d.discountPercent),
    },
    errors,
  };
}

/** Only the fields that changed (PATCH semantics). */
export function diffProduct(before: ProductInput, after: ProductInput): Partial<ProductInput> {
  const out: Partial<ProductInput> = {};
  for (const key of Object.keys(after) as (keyof ProductInput)[]) {
    if (after[key] !== before[key]) (out as Record<string, unknown>)[key] = after[key];
  }
  return out;
}

const ERROR_COPY: Record<string, string> = {
  authentication_required: 'Your session has expired. Please sign in again.',
  not_an_admin: 'This account does not have admin access.',
  invalid_credentials: 'Email or password is incorrect.',
  rate_limited: 'Too many attempts. Wait a minute and try again.',
  validation_failed: 'Some fields are not valid.',
  sku_taken: 'Another product already uses this SKU.',
  invalid_transition: 'The order cannot move to that status from its current one.',
  product_not_found: 'That product no longer exists.',
  order_not_found: 'That order no longer exists.',
  user_not_found: 'That user no longer exists.',
  cannot_demote_self: 'You cannot remove your own admin role.',
  media_storage_unavailable: 'Image storage (Amazon S3) is not configured for this environment.',
  unsupported_image: 'Use a JPEG, PNG or WebP image.',
  image_too_large: 'Image is larger than 3 MB.',
  email_disabled: 'E-mail delivery (Amazon SES) is disabled in this environment.',
  recipient_not_verified: 'SES sandbox: this recipient address must be verified first.',
  upstream_unavailable: 'A platform service is not responding. Try again in a moment.',
  network_error: 'Cannot reach the admin API. Check your connection.',
  nothing_to_update: 'Nothing changed.',
  cross_origin_request_blocked: 'Request blocked by CSRF protection. Reload the page.',
};

export function errorMessage(code: string): string {
  return ERROR_COPY[code] ?? 'Something went wrong. Please try again.';
}
