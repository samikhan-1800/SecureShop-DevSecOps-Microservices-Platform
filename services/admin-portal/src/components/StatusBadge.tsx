import { Badge } from './ui';
import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PRODUCT_STATUS_LABEL, PRODUCT_STATUS_TONE } from '@/lib/format';
import type { OrderStatus, ProductStatus } from '@/lib/types';

export function OrderBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER_STATUS_TONE[status]}>{ORDER_STATUS_LABEL[status]}</Badge>;
}

export function ProductBadge({ status }: { status: ProductStatus }) {
  return <Badge tone={PRODUCT_STATUS_TONE[status]}>{PRODUCT_STATUS_LABEL[status]}</Badge>;
}
