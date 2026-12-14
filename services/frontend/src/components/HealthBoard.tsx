'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { PlatformHealth } from '@/lib/types';

/** Polls the gateway's aggregated /api/health so the chaos demo is visible live. */
export function HealthBoard() {
  const [health, setHealth] = useState<PlatformHealth | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      api.health().then((h) => {
        if (alive) setHealth(h);
      });
    tick();
    const timer = setInterval(tick, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!health) return <div className="ss-skeleton" style={{ minHeight: 90 }} />;

  const overall = health.status === 'ok' ? 'ss-badge--ok' : health.status === 'degraded' ? 'ss-badge--warn' : 'ss-badge--bad';
  return (
    <div className="ss-stack" data-testid="health-board">
      <div className="ss-row">
        <span className={`ss-badge ${overall}`} data-testid="health-status">
          <span className="ss-dot" /> Platform {health.status}
        </span>
        {health.version && <span className="ss-muted ss-mono">build {health.version.slice(0, 7)}</span>}
        <span className="ss-muted" style={{ fontSize: 13 }}>
          refreshes every 5s
        </span>
      </div>
      <div className="ss-health">
        {Object.entries(health.services).map(([name, s]) => (
          <div key={name} className="ss-card ss-health__item">
            <strong>{name}</strong>
            <span className={`ss-badge ${s.status === 'up' ? 'ss-badge--ok' : 'ss-badge--bad'}`}>
              <span className="ss-dot" /> {s.status}
            </span>
            <span className="ss-muted ss-mono" style={{ fontSize: 13 }}>
              {s.latencyMs} ms
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
