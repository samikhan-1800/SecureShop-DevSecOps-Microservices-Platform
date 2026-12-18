/** Shapes served by admin-service (which fans out to the platform services). */

export type Role = 'ADMIN' | 'CUSTOMER';

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface Customer extends AdminUser {
  phone: string | null;
  createdAt: string;
  addressCount?: number;
}

export interface Address {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export interface UserStats {
  total: number;
  admins: number;
  customers: number;
  newLast7Days: number;
}

export const PRODUCT_STATUSES = ['ACTIVE', 'OUT_OF_STOCK', 'ARCHIVED'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  priceCents: number;
  finalPriceCents: number;
  discountPercent: number;
  category: string;
  stock: number;
  accent: string;
  rating: number;
  status: ProductStatus;
  available: boolean;
  imageUrl: string | null;
}

export interface ProductSummary {
  total: number;
  lowStock: number;
  outOfStock: number;
  discounted: number;
}

export interface ProductInput {
  sku: string;
  name: string;
  description: string;
  priceCents: number;
  category: string;
  stock: number;
  accent: string;
  rating: number;
  status: ProductStatus;
  discountPercent: number;
}

export const ORDER_STATUSES = ['PENDING', 'PAID', 'PAYMENT_FAILED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED'] as const;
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
  createdAt: string;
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
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  events: OrderEvent[];
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface OrderStats {
  windowDays: number;
  revenueCents: number;
  orders: number;
  paidOrders: number;
  averageOrderCents: number;
  itemsSold: number;
  byStatus: Record<OrderStatus, number>;
  series: { date: string; revenueCents: number; orders: number }[];
  topProducts: { productId: string; name: string; quantity: number; revenueCents: number }[];
  recent: { id: string; status: OrderStatus; totalCents: number; customerName: string; customerEmail: string; createdAt: string }[];
}

export interface EmailStatus {
  provider: 'ses' | 'disabled';
  sandbox: boolean | null;
  sendingEnabled: boolean | null;
  sender: string | null;
  identities: { identity: string; type: string; verified: boolean; status: string }[];
  quota: { max24Hour: number; sentLast24Hours: number; maxPerSecond: number } | null;
  opsChannel?: 'sns' | 'log';
}

export interface DeliveryResult {
  status: 'sent' | 'failed' | 'skipped';
  messageId?: string;
  error?: string;
}

export interface SentNotification {
  id: string;
  type: string;
  userId: string;
  recipient: string | null;
  subject: string;
  orderId: string | null;
  email: DeliveryResult;
  sns: DeliveryResult;
  sentAt: string;
}

export interface ServiceHealth {
  status: 'up' | 'down';
  latencyMs: number;
}

export interface PlatformHealth {
  status: string;
  version?: string;
  services: Record<string, ServiceHealth>;
  timestamp?: string;
}

/** One dashboard section: each degrades on its own. */
export interface Section<T> {
  data: T | null;
  error: string | null;
}

export interface Overview {
  users: Section<UserStats>;
  orders: Section<OrderStats>;
  products: Section<{ items: Product[]; summary: ProductSummary; media: 's3' | 'disabled' }>;
  email: Section<EmailStatus>;
  health: PlatformHealth;
}
