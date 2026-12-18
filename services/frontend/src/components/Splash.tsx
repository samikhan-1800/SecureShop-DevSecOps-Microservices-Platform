'use client';

import { useEffect, useState } from 'react';
import { Logo } from './Header';
import { Lottie } from './Lottie';

/** Branded Lottie splash on the first visit of a browser session. */
export function Splash() {
  const [phase, setPhase] = useState<'pending' | 'show' | 'hide' | 'done'>('pending');

  useEffect(() => {
    if (sessionStorage.getItem('ss-splash-seen')) {
      setPhase('done');
      return;
    }
    sessionStorage.setItem('ss-splash-seen', '1');
    setPhase('show');
    const hide = setTimeout(() => setPhase('hide'), 1500);
    const done = setTimeout(() => setPhase('done'), 2100);
    return () => {
      clearTimeout(hide);
      clearTimeout(done);
    };
  }, []);

  if (phase === 'pending' || phase === 'done') return null;
  return (
    <div className={`ss-splash ${phase === 'hide' ? 'ss-splash--hide' : ''}`} data-testid="splash">
      <div className="ss-splash__inner">
        <Lottie name="loader" className="ss-splash__anim" label="Loading SecureShop" />
        <span className="ss-logo">
          <Logo />
        </span>
        <span className="ss-subtle" style={{ fontSize: 13 }}>
          Securing your session…
        </span>
      </div>
    </div>
  );
}
