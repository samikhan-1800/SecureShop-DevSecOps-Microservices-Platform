export type ProductStatus = 'ACTIVE' | 'OUT_OF_STOCK' | 'ARCHIVED';

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  priceCents: number;
  category: string;
  stock: number;
  accent: string;
  rating: number;
  status?: ProductStatus;
  discountPercent?: number;
  /** Price after discount (equals priceCents when there is none). */
  finalPriceCents?: number;
  /** Active and in stock. */
  available?: boolean;
  /** Admin-uploaded photo (S3), when there is one. */
  imageUrl?: string | null;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role?: 'ADMIN' | 'CUSTOMER';
  phone?: string | null;
  createdAt?: string;
}

export interface CartItem {
  productId: string;
  sku?: string;
  name: string;
  category: string;
  accent: string;
  imageUrl?: string | null;
  unitPriceCents: number;
  originalUnitPriceCents?: number;
  discountPercent?: number;
  quantity: number;
  lineTotalCents: number;
  available?: boolean;
  stock?: number;
}

export interface Cart {
  items: CartItem[];
  itemCount: number;
  subtotalCents?: number;
  discountCents?: number;
  totalCents: number;
  allAvailable?: boolean;
}

export interface AddressInput {
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export interface Address extends Omit<AddressInput, 'line2'> {
  id: string;
  line2: string | null;
  createdAt?: string;
}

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

export type OrderStatus = 'PENDING' | 'PAID' | 'PAYMENT_FAILED' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'REFUNDED';

export interface OrderItem {
  productId: string;
  sku?: string;
  name: string;
  unitPriceCents: number;
  originalUnitPriceCents?: number;
  discountPercent?: number;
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
  status: OrderStatus;
  totalCents: number;
  subtotalCents?: number;
  discountCents?: number;
  shippingCents?: number;
  paymentId: string | null;
  paymentLast4?: string | null;
  paymentBrand?: string | null;
  failureReason: string | null;
  customerName?: string;
  customerEmail?: string;
  shippingAddress?: ShippingAddress | null;
  trackingNumber?: string | null;
  createdAt: string;
  updatedAt?: string;
  items: OrderItem[];
  events?: OrderEvent[];
}

export interface ServiceHealth {
  status: 'up' | 'down';
  latencyMs: number;
}

export interface PlatformHealth {
  status: 'ok' | 'degraded' | 'unreachable';
  version?: string;
  services: Record<string, ServiceHealth>;
  timestamp?: string;
}
