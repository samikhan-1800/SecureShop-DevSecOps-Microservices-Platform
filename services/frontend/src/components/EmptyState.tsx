import type { ReactNode } from 'react';
import { Lottie, type AnimationName } from './Lottie';

export function EmptyState({
  title,
  children,
  testId,
  animation = 'empty',
}: {
  title: string;
  children?: ReactNode;
  testId?: string;
  animation?: AnimationName;
}) {
  return (
    <div className="ss-card ss-state" data-testid={testId}>
      <Lottie name={animation} className="ss-state__anim" />
      <h2 className="ss-h2">{title}</h2>
      {children}
    </div>
  );
}
