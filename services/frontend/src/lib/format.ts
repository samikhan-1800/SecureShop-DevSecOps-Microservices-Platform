import type { AddressInput, Order, OrderStatus, Product } from './types';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatPrice(cents: number): string {
  return money.format(cents / 100);
}

export function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function pluralize(n: number, word: string, plural = `${word}s`): string {
  return `${n} ${n === 1 ? word : plural}`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Human receipt number, identical to the PDF: SS-YYYYMMDD-SHORTID. */
export function receiptNumber(order: Pick<Order, 'id' | 'createdAt'>): string {
  const d = new Date(order.createdAt);
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `SS-${ymd}-${shortId(order.id)}`;
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  PAID: 'Paid',
  PENDING: 'Processing payment',
  PAYMENT_FAILED: 'Payment failed',
  PROCESSING: 'Preparing',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

export const ORDER_STATUS_BADGE: Record<OrderStatus, string> = {
  PAID: 'ss-badge--ok',
  PENDING: 'ss-badge--warn',
  PAYMENT_FAILED: 'ss-badge--bad',
  PROCESSING: 'ss-badge--primary',
  SHIPPED: 'ss-badge--primary',
  DELIVERED: 'ss-badge--ok',
  CANCELLED: '',
  REFUNDED: '',
};

/** Customers may cancel until the parcel leaves the warehouse (mirrors order-service). */
export const CUSTOMER_CANCELLABLE: readonly OrderStatus[] = ['PAID', 'PROCESSING'];

/** The happy path shown as a progress tracker on the order page. */
export const FULFILMENT_STEPS: readonly OrderStatus[] = ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'];

/** Index of the reached step in FULFILMENT_STEPS, or -1 for off-path statuses. */
export function fulfilmentStep(status: OrderStatus): number {
  return FULFILMENT_STEPS.indexOf(status);
}

/** Final price, discount and availability with safe defaults for older API replies. */
export function pricing(p: Pick<Product, 'priceCents' | 'stock' | 'discountPercent' | 'finalPriceCents' | 'available' | 'status'>) {
  const discount = p.discountPercent ?? 0;
  const final = p.finalPriceCents ?? Math.round((p.priceCents * (100 - discount)) / 100);
  const available = p.available ?? ((p.status ?? 'ACTIVE') === 'ACTIVE' && p.stock > 0);
  return { final, original: p.priceCents, discount, onSale: discount > 0 && final < p.priceCents, available, savings: p.priceCents - final };
}

export const emptyAddress = (name = ''): AddressInput => ({
  label: 'Home',
  fullName: name,
  phone: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  postalCode: '',
  country: 'United States',
  isDefault: false,
});

/** Client-side checks mirroring auth-service / order-service validation. */
export function validateAddress(a: AddressInput): Partial<Record<keyof AddressInput, string>> {
  const e: Partial<Record<keyof AddressInput, string>> = {};
  const need = (k: keyof AddressInput, label: string, min = 1, max = 120) => {
    const v = String(a[k] ?? '').trim();
    if (v.length < min) e[k] = `${label} is required`;
    else if (v.length > max) e[k] = `${label} is too long`;
  };
  need('fullName', 'Full name', 1, 80);
  need('line1', 'Street address');
  need('city', 'City', 1, 60);
  need('state', 'State / region', 1, 60);
  need('postalCode', 'Postal code', 2, 16);
  need('country', 'Country', 2, 60);
  if (!/^[+()\d\s-]{6,32}$/.test(a.phone.trim())) e.phone = 'Enter a valid phone number';
  if (a.line2.length > 120) e.line2 = 'Too long';
  if (!a.label.trim() || a.label.length > 30) e.label = 'Give this address a short name';
  return e;
}

export function addressLines(a: { line1: string; line2?: string | null; city: string; state: string; postalCode: string; country: string }): string[] {
  return [a.line1, a.line2 || '', `${a.city}, ${a.state} ${a.postalCode}`, a.country].filter(Boolean);
}

/** Human message for API error codes returned by the gateway/services. */
export function errorMessage(code: string): string {
  const messages: Record<string, string> = {
    invalid_credentials: 'That e-mail and password do not match.',
    email_taken: 'An account with this e-mail already exists.',
    validation_error: 'Please check the highlighted fields.',
    rate_limited: 'Too many attempts. Please wait a minute and try again.',
    authentication_required: 'Please sign in to continue.',
    cart_empty: 'Your cart is empty.',
    payment_declined: 'Your payment was declined.',
    insufficient_funds: 'The card was declined (insufficient funds).',
    card_expired: 'This card has expired.',
    invalid_card_number: 'That card number is not valid.',
    upstream_unavailable: 'The service is temporarily unavailable. Please try again.',
    product_unavailable: 'This product is currently unavailable.',
    insufficient_stock: 'Not enough units in stock for that quantity.',
    items_unavailable: 'Some items in your cart are no longer available. Review your cart and try again.',
    wrong_password: 'Your current password is incorrect.',
    password_unchanged: 'Choose a password different from the current one.',
    address_limit_reached: 'You can save up to 10 addresses. Remove one first.',
    address_not_found: 'That address no longer exists.',
    order_not_found: 'We could not find that order.',
    order_not_cancellable: 'This order has already shipped and can no longer be cancelled.',
    receipt_unavailable: 'A receipt is available once payment succeeds.',
    network_error: 'You appear to be offline. Check your connection and try again.',
    auth_unavailable: 'Sign-in is temporarily unavailable. Please try again shortly.',
  };
  return messages[code] ?? 'Something went wrong. Please try again.';
}
