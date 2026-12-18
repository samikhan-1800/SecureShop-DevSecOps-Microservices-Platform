/**
 * Product photography (Unsplash License, bundled in public/products so the store
 * makes no third-party requests). Keyed by catalogue id, which the seed migration
 * fixes, so cart lines and order items, which carry only productId, resolve too.
 */
const SKU_BY_ID: Record<string, string> = {
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000001': 'aud-hal-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000002': 'aud-peb-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000003': 'aud-drf-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000004': 'wea-tid-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000005': 'wea-orb-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000006': 'hom-emb-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000007': 'hom-hrt-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000008': 'wrk-lum-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000009': 'wrk-grv-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000010': 'wrk-key-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000011': 'out-sum-01',
  '0b8e4f1a-6c2d-4e9b-8f3a-000000000012': 'out-can-01',
};

const KNOWN_SKUS = new Set(Object.values(SKU_BY_ID));

/** Cover photo per category, used by the "Shop by category" tiles. */
export const CATEGORY_COVER: Record<string, string> = {
  Audio: 'aud-hal-01',
  Wearables: 'wea-orb-01',
  Workspace: 'wrk-key-01',
  Home: 'hom-hrt-01',
  Outdoor: 'out-can-01',
};

function path(sku: string): string {
  return `/products/${sku}.webp`;
}

/**
 * Image URL for a product: the admin-uploaded photo (S3, via product-service)
 * first, then the bundled photo by id, then by SKU. Null when there is none.
 */
export function productImage(ref: { id?: string; productId?: string; sku?: string; imageUrl?: string | null }): string | null {
  if (ref.imageUrl) return ref.imageUrl;
  const id = ref.id ?? ref.productId;
  const byId = id ? SKU_BY_ID[id] : undefined;
  if (byId) return path(byId);
  const sku = ref.sku?.toLowerCase();
  return sku && KNOWN_SKUS.has(sku) ? path(sku) : null;
}

/** Cover photo for a category, or null for a category without one. */
export function categoryImage(category: string): string | null {
  const sku = CATEGORY_COVER[category];
  return sku ? path(sku) : null;
}
