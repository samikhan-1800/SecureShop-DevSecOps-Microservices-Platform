'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Icon } from '@/components/Icon';

/** Route-level error boundary: an unexpected rendering error never blanks the store. */
export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="ss-card ss-state ss-state--error" role="alert">
      <span className="ss-state__icon">
        <Icon name="alert" size={24} />
      </span>
      <h1 className="ss-h2">Something went wrong on this page</h1>
      <p className="ss-muted" style={{ margin: 0 }}>
        It is not you, it is us. Try again, or head back to the shop.
      </p>
      <div className="ss-row" style={{ justifyContent: 'center' }}>
        <button type="button" className="ss-btn ss-btn--primary" onClick={reset}>
          <Icon name="refresh" size={16} /> Try again
        </button>
        <Link href="/" className="ss-btn">
          Back to the shop
        </Link>
      </div>
    </div>
  );
}
