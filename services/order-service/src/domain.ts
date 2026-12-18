/** Order domain: types, the fulfilment state machine and dashboard maths (pure, unit-tested). */

export const ORDER_STATUSES = [
  'PENDING',
  'PAID',
  'PAYMENT_FAILED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface ShippingAddress {
  fullName: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  unitPriceCents: number;
  originalUnitPriceCents: number;
  discountPercent: number;
  quantity: number;
}

export interface OrderEvent {
  status: OrderStatus;
  note: string | null;
  actor: string;
  createdAt: Date;
}

export interface Order {
  id: string;
  userId: string;
  status: OrderStatus;
  totalCents: number;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  paymentId: string | null;
  paymentLast4: string | null;
  paymentBrand: string | null;
  failureReason: string | null;
  customerEmail: string;
  customerName: string;
  shippingAddress: ShippingAddress | null;
  trackingNumber: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: OrderItem[];
  events: OrderEvent[];
}

/** Which status an order may move to next (admin console + customer cancel). */
export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['CANCELLED'],
  PAYMENT_FAILED: ['CANCELLED'],
  PAID: ['PROCESSING', 'SHIPPED', 'CANCELLED', 'REFUNDED'],
  PROCESSING: ['SHIPPED', 'CANCELLED', 'REFUNDED'],
  SHIPPED: ['DELIVERED', 'REFUNDED'],
  DELIVERED: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Customers may cancel until the parcel has left the warehouse. */
export const CUSTOMER_CANCELLABLE: readonly OrderStatus[] = ['PAID', 'PROCESSING'];

/** Statuses that count as revenue. */
export const REVENUE_STATUSES: readonly OrderStatus[] = ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: 'Awaiting payment',
  PAID: 'Confirmed',
  PAYMENT_FAILED: 'Payment failed',
  PROCESSING: 'Processing',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

export function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

/** Human receipt number, e.g. SS-20261219-0B8E4F1A. */
export function receiptNumber(order: Pick<Order, 'id' | 'createdAt'>): string {
  const d = order.createdAt;
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `SS-${ymd}-${shortId(order.id)}`;
}

export function cardBrand(number: string): string {
  const d = number.replace(/\D/g, '');
  if (d.startsWith('4')) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(d)) return 'Mastercard';
  if (/^3[47]/.test(d)) return 'Amex';
  return 'Card';
}

const day = (d: Date) => d.toISOString().slice(0, 10);

export interface Stats {
  windowDays: number;
  revenueCents: number;
  orders: number;
  paidOrders: number;
  averageOrderCents: number;
  itemsSold: number;
  byStatus: Record<OrderStatus, number>;
  series: { date: string; revenueCents: number; orders: number }[];
  topProducts: { productId: string; name: string; quantity: number; revenueCents: number }[];
  recent: { id: string; status: OrderStatus; totalCents: number; customerName: string; customerEmail: string; createdAt: Date }[];
}

/** Dashboard figures for the orders placed in the last `windowDays` days. */
export function computeStats(orders: Order[], now: Date, windowDays = 30, seriesDays = 14): Stats {
  const since = now.getTime() - windowDays * 86_400_000;
  const inWindow = orders.filter((o) => o.createdAt.getTime() >= since);
  const paid = inWindow.filter((o) => REVENUE_STATUSES.includes(o.status));

  const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) as Record<OrderStatus, number>;
  for (const o of inWindow) byStatus[o.status]++;

  const series = Array.from({ length: seriesDays }, (_, i) => {
    const date = day(new Date(now.getTime() - (seriesDays - 1 - i) * 86_400_000));
    const dayOrders = paid.filter((o) => day(o.createdAt) === date);
    return { date, orders: dayOrders.length, revenueCents: dayOrders.reduce((n, o) => n + o.totalCents, 0) };
  });

  const products = new Map<string, Stats['topProducts'][number]>();
  for (const item of paid.flatMap((o) => o.items)) {
    const p = products.get(item.productId) ?? { productId: item.productId, name: item.name, quantity: 0, revenueCents: 0 };
    p.quantity += item.quantity;
    p.revenueCents += item.unitPriceCents * item.quantity;
    products.set(item.productId, p);
  }

  const revenueCents = paid.reduce((n, o) => n + o.totalCents, 0);
  return {
    windowDays,
    revenueCents,
    orders: inWindow.length,
    paidOrders: paid.length,
    averageOrderCents: paid.length ? Math.round(revenueCents / paid.length) : 0,
    itemsSold: paid.reduce((n, o) => n + o.items.reduce((m, i) => m + i.quantity, 0), 0),
    byStatus,
    series,
    topProducts: [...products.values()].sort((a, b) => b.revenueCents - a.revenueCents).slice(0, 5),
    recent: [...inWindow]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 6)
      .map((o) => ({
        id: o.id,
        status: o.status,
        totalCents: o.totalCents,
        customerName: o.customerName,
        customerEmail: o.customerEmail,
        createdAt: o.createdAt,
      })),
  };
}

/** What notification-service needs to render an e-mail. */
export function notificationOrder(o: Order) {
  return {
    id: o.id,
    receiptNumber: receiptNumber(o),
    status: o.status,
    statusLabel: STATUS_LABEL[o.status],
    totalCents: o.totalCents,
    subtotalCents: o.subtotalCents,
    discountCents: o.discountCents,
    shippingCents: o.shippingCents,
    trackingNumber: o.trackingNumber,
    createdAt: o.createdAt.toISOString(),
    items: o.items.map((i) => ({ name: i.name, quantity: i.quantity, unitPriceCents: i.unitPriceCents })),
    shippingAddress: o.shippingAddress,
    paymentBrand: o.paymentBrand,
    paymentLast4: o.paymentLast4,
  };
}
