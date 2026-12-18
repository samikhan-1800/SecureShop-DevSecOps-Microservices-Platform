import type { ReactNode } from 'react';
import { productImage } from '@/lib/productImages';

/** Fallback illustrations, drawn in code, for products without a photo. */
const glyphs: Record<string, ReactNode> = {
  Audio: (
    <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round">
      <path d="M18 62V50a32 32 0 0 1 64 0v12" />
      <rect x="12" y="58" width="18" height="28" rx="7" fill="currentColor" />
      <rect x="70" y="58" width="18" height="28" rx="7" fill="currentColor" />
    </svg>
  ),
  Wearables: (
    <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round">
      <path d="M36 22l4-14h20l4 14M36 78l4 14h20l4-14" />
      <rect x="24" y="22" width="52" height="56" rx="16" fill="currentColor" fillOpacity=".18" />
      <path d="M50 38v14l9 6" />
    </svg>
  ),
  Home: (
    <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 34h48v34a16 16 0 0 1-16 16H36a16 16 0 0 1-16-16z" fill="currentColor" fillOpacity=".18" />
      <path d="M68 44h6a10 10 0 0 1 0 20h-6M34 12c-4 6 4 8 0 14M50 12c-4 6 4 8 0 14" />
    </svg>
  ),
  Workspace: (
    <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M30 88h40M50 88V52M50 52L30 30M30 30l14-14" />
      <path d="M44 16l22 22-14 4-12-12z" fill="currentColor" />
      <path d="M70 46l8 8" strokeOpacity=".5" />
    </svg>
  ),
  Outdoor: (
    <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 84l30-50 16 26 10-14 28 38z" fill="currentColor" fillOpacity=".18" />
      <circle cx="72" cy="22" r="8" fill="currentColor" />
    </svg>
  ),
};

const fallback = (
  <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinejoin="round">
    <path d="M22 36h56l-6 48H28z" fill="currentColor" fillOpacity=".18" />
    <path d="M36 36a14 14 0 0 1 28 0" />
  </svg>
);

export function ProductArt({
  category,
  image,
  alt = '',
  children,
  className = '',
  eager = false,
}: {
  category: string;
  /** Photo URL from lib/productImages; the category illustration is the fallback. */
  image?: string | null;
  alt?: string;
  children?: ReactNode;
  className?: string;
  eager?: boolean;
}) {
  const tone = `ss-art--${category.replace(/[^A-Za-z]/g, '')}`;
  if (image) {
    return (
      <div className={`ss-art ss-art--photo ${tone} ${className}`}>
        {/* Static, pre-sized WebP from /public: next/image optimisation is not needed. */}
        <img src={image} alt={alt} width={1200} height={900} loading={eager ? 'eager' : 'lazy'} decoding="async" />
        {children}
      </div>
    );
  }
  return (
    <div className={`ss-art ${tone} ${className}`} aria-hidden>
      {glyphs[category] ?? fallback}
      {children}
    </div>
  );
}

/** Small square photo for cart, checkout and order rows. */
export function ProductThumb({ productId, imageUrl, sku }: { productId: string; imageUrl?: string | null; sku?: string }) {
  const src = productImage({ productId, imageUrl, sku });
  return (
    <span className="ss-thumb" aria-hidden>
      {src && <img src={src} alt="" width={1200} height={900} loading="lazy" decoding="async" />}
    </span>
  );
}

export function Stars({ rating, showValue = false }: { rating: number; showValue?: boolean }) {
  const full = Math.round(rating);
  return (
    <span className="ss-stars" aria-label={`Rated ${rating.toFixed(1)} out of 5`}>
      <span>
        {'★'.repeat(full)}
        <span style={{ opacity: 0.25 }}>{'★'.repeat(5 - full)}</span>
      </span>
      {showValue && <small>{rating.toFixed(1)}</small>}
    </span>
  );
}
