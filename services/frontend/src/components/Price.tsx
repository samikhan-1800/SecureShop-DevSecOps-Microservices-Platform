import { formatPrice, pricing } from '@/lib/format';
import type { Product } from '@/lib/types';

/** Current price with the original struck through when the product is on sale. */
export function Price({ product, size }: { product: Product; size?: number }) {
  const p = pricing(product);
  return (
    <span className="ss-price-wrap">
      <span className={`ss-price${p.onSale ? ' ss-price--sale' : ''}`} style={size ? { fontSize: size } : undefined} data-testid="price">
        {formatPrice(p.final)}
      </span>
      {p.onSale && <s className="ss-price-was">{formatPrice(p.original)}</s>}
    </span>
  );
}
