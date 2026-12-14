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
}

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface CartItem {
  productId: string;
  name: string;
  category: string;
  accent: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface Cart {
  items: CartItem[];
  itemCount: number;
  totalCents: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
}

export interface Order {
  id: string;
  status: 'PENDING' | 'PAID' | 'PAYMENT_FAILED';
  totalCents: number;
  paymentId: string | null;
  failureReason: string | null;
  createdAt: string;
  items: OrderItem[];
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
