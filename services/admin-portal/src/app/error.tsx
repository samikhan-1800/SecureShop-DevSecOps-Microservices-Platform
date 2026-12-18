'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui';

/** Last-resort boundary: a rendering bug shows a recoverable card, never a blank page. */
export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="card">
      <ErrorState error={error} onRetry={reset} title="This page hit an unexpected error" />
    </div>
  );
}
