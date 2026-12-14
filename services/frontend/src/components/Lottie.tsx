'use client';

import dynamic from 'next/dynamic';
import cartAdd from '@/animations/cart-add.json';
import empty from '@/animations/empty.json';
import loader from '@/animations/loader.json';
import success from '@/animations/success.json';

// lottie-web touches `document` when imported, so it must never run during
// server rendering.
const LottiePlayer = dynamic(() => import('lottie-react'), { ssr: false });

const animations = { 'cart-add': cartAdd, empty, loader, success } as const;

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
  return (
    <div className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <LottiePlayer animationData={animations[name]} loop={loop} autoplay />
    </div>
  );
}
