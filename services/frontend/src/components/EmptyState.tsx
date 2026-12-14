import type { ReactNode } from 'react';
import { Lottie } from './Lottie';

export function EmptyState({ title, children, testId }: { title: string; children?: ReactNode; testId?: string }) {
  return (
    <div className="ss-card ss-state" data-testid={testId}>
      <Lottie name="empty" className="ss-state__anim" />
      <h2 className="ss-h2">{title}</h2>
      {children}
    </div>
  );
}
