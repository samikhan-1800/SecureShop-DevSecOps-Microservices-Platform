'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** Page frame. The architecture page runs edge-to-edge (full-width hero band), everything else is contained. */
export function MainShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const bleed = pathname.startsWith('/architecture');
  return (
    <main key={pathname} className={`ss-main ${bleed ? 'ss-main--bleed' : ''}`}>
      {children}
    </main>
  );
}
