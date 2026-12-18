import Link from 'next/link';
import { EmptyState } from '@/components/EmptyState';

export default function NotFound() {
  return (
    <EmptyState title="This page wandered off">
      <p className="ss-muted" style={{ margin: 0 }}>
        The link may be broken, or the page may have moved.
      </p>
      <Link href="/" className="ss-btn ss-btn--primary">
        Back to the shop
      </Link>
    </EmptyState>
  );
}
