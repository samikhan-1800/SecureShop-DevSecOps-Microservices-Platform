'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import cartAdd from '@/animations/cart-add.json';
import empty from '@/animations/empty.json';
import hero from '@/animations/hero.json';
import loader from '@/animations/loader.json';
import rocket from '@/animations/rocket.json';
import shield from '@/animations/shield.json';
import success from '@/animations/success.json';

// lottie-web touches `document` when imported, so it must never run during
// server rendering.
const LottiePlayer = dynamic(() => import('lottie-react'), { ssr: false });

/** Every animation is generated from code by scripts/generate-animations.mjs. */
const animations = { 'cart-add': cartAdd, empty, hero, loader, rocket, shield, success } as const;

export type AnimationName = keyof typeof animations;

export function Lottie({
  name,
  loop = true,
  className,
  label,
}: {
  name: AnimationName;
  loop?: boolean;
  className?: string;
  label?: string;
}) {
  // Respect the OS "reduce motion" setting: show the first frame, don't play.
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const on = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  return (
    <div className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <LottiePlayer animationData={animations[name]} loop={loop && !reduced} autoplay={!reduced} />
    </div>
  );
}
