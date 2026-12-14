import Link from 'next/link';
import { EmptyState } from '@/components/EmptyState';

export default function NotFound() {
  return (
    <EmptyState title="This page wandered off">
      <p className="ss-muted">The link may be broken or the page may have moved.</p>
      <Link href="/" className="ss-btn">
        Back to the shop
      </Link>
    </EmptyState>
  );
}
