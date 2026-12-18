'use client';

import { useEffect, useState } from 'react';
import { api } from './api';
import type { PlatformHealth } from './types';

/** Polls the gateway's aggregated /api/health (every 5 s by default). */
export function useHealth(intervalMs = 5000): PlatformHealth | null {
  const [health, setHealth] = useState<PlatformHealth | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => {
      api
        .health()
        .then((h) => {
          if (alive) setHealth(h);
        })
        .catch(() => undefined);
    };
    tick();
    const timer = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [intervalMs]);
  return health;
}
