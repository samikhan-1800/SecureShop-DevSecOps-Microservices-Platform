import { Icon } from './Icon';
import { productImage } from '@/lib/productImages';

/** Product photo: the S3 upload when there is one, else the bundled catalogue photo. */
export function Thumb({ product, large }: { product: { id?: string; productId?: string; sku?: string; imageUrl?: string | null; name?: string }; large?: boolean }) {
  const src = product.imageUrl ?? productImage(product);
  return (
    <span className={`thumb${large ? ' thumb--lg' : ''}`}>
      {src ? (
        <img src={src} alt="" loading="lazy" />
      ) : (
        <Icon name="image" size={large ? 24 : 18} />
      )}
    </span>
  );
}
