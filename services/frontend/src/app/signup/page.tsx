import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthForm } from '@/components/AuthForm';

export const metadata: Metadata = { title: 'Create account' };

export default function Page() {
  return (
    <Suspense fallback={<div className="ss-skeleton" />}>
      <AuthForm mode="signup" />
    </Suspense>
  );
}
