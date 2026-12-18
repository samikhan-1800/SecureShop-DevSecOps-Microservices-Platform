'use client';

import type { ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/format';
import { Icon } from './Icon';

export const errorCode = (err: unknown) => (err instanceof ApiError ? err.code : 'request_failed');

/** Recoverable error card with a retry button. */
export function ErrorCard({ error, title = 'We could not load this', onRetry }: { error: unknown; title?: string; onRetry?: () => void }) {
  return (
    <div className="ss-card ss-state ss-state--error" role="alert">
      <span className="ss-state__icon">
        <Icon name="alert" size={24} />
      </span>
      <h2 className="ss-h3">{title}</h2>
      <p className="ss-muted" style={{ margin: 0 }}>
        {errorMessage(errorCode(error))}
      </p>
      {onRetry && (
        <button type="button" className="ss-btn" onClick={onRetry}>
          <Icon name="refresh" size={16} /> Try again
        </button>
      )}
    </div>
  );
}

export function Bone({ w = '100%', h = 14, r = 8, style }: { w?: number | string; h?: number; r?: number; style?: React.CSSProperties }) {
  return <span className="ss-bone" style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden />;
}

/** Skeleton for list pages (orders, addresses). */
export function ListSkeleton({ rows = 3, children }: { rows?: number; children?: ReactNode }) {
  return (
    <div className="ss-stack" aria-busy="true" aria-label="Loading">
      {children}
      {Array.from({ length: rows }, (_, i) => (
        <div className="ss-card ss-card--pad ss-stack" key={i} style={{ gap: 12 }}>
          <div className="ss-row" style={{ gap: 12 }}>
            <Bone w={40} h={40} r={12} />
            <div className="ss-stack" style={{ gap: 6, flex: 1 }}>
              <Bone w="30%" />
              <Bone w="18%" h={11} />
            </div>
            <Bone w={80} h={22} />
          </div>
          <Bone h={46} r={12} />
        </div>
      ))}
    </div>
  );
}

/** Skeleton for two-column pages (checkout, order detail, account). */
export function TwoColSkeleton() {
  return (
    <div className="ss-stack" aria-busy="true" aria-label="Loading">
      <Bone w={260} h={34} />
      <div className="ss-two-col">
        <div className="ss-card ss-card--pad ss-stack">
          <Bone h={18} w="40%" />
          <Bone h={44} />
          <Bone h={44} />
          <Bone h={44} />
          <Bone h={48} w="50%" />
        </div>
        <div className="ss-card ss-card--pad ss-stack">
          <Bone h={18} w="50%" />
          <Bone h={46} />
          <Bone h={46} />
          <Bone h={30} />
        </div>
      </div>
    </div>
  );
}
