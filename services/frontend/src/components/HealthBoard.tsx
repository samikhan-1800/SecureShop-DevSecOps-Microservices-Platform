'use client';

import servicesData from '@/data/services.json';
import { useHealth } from '@/lib/useHealth';
import { Icon, type IconName } from './Icon';

interface ServiceInfo {
  name: string;
  /** Key in /api/health `services`; frontend has none (it is serving this page). */
  key?: string;
  icon: IconName;
  tone: string;
  role: string;
  meta: string[];
}

/** Service catalogue content lives in src/data/services.json. */
const SERVICES = servicesData as unknown as ServiceInfo[];

/** Live service catalogue: polls the gateway's aggregated /api/health so the chaos demo is visible as it happens. */
export function HealthBoard() {
  const health = useHealth();

  if (!health) return <div className="ss-skeleton" style={{ minHeight: 280 }} />;

  const overall = health.status === 'ok' ? 'ss-badge--ok' : health.status === 'degraded' ? 'ss-badge--warn' : 'ss-badge--bad';
  const up = Object.values(health.services).filter((s) => s.status === 'up').length;
  const maxLatency = Math.max(20, ...Object.values(health.services).map((s) => s.latencyMs));

  return (
    <div data-testid="health-board">
      <div className="ss-health-head">
        <span className={`ss-badge ${overall}`} data-testid="health-status">
          <span className="ss-dot" /> Platform {health.status}
        </span>
        <span className="ss-badge ss-badge--primary">
          {up}/{Object.keys(health.services).length} services up
        </span>
        {health.version && <span className="ss-badge ss-mono">build {health.version.slice(0, 7)}</span>}
        <span className="ss-subtle" style={{ fontSize: 13 }}>
          <Icon name="refresh" size={13} style={{ display: 'inline', verticalAlign: '-2px' }} /> live · refreshes every 5 s
        </span>
      </div>
      <div className="ss-svc-grid">
        {SERVICES.map((svc) => {
          const s = svc.key ? health.services[svc.key] : undefined;
          const isUp = svc.key ? s?.status === 'up' : true;
          // The admin services sit on the isolated admin node: the public gateway deliberately cannot see them.
          const isolated = !svc.key && svc.name.startsWith('admin-');
          return (
            <article key={svc.name} className="ss-card ss-card--hover ss-svc" data-testid="service-card">
              <div className="ss-svc__top">
                <span className={`ss-icon-tile ${svc.tone}`}>
                  <Icon name={svc.icon} size={19} />
                </span>
                <span className="ss-svc__name">{svc.name}</span>
                <span className="ss-spacer" />
                {isolated ? (
                  <span className="ss-badge ss-badge--primary" title="Runs on the separate admin node and IP">
                    <Icon name="lock" size={12} /> admin node
                  </span>
                ) : (
                  <span className={`ss-badge ${isUp ? 'ss-badge--ok' : 'ss-badge--bad'}`}>
                    <span className="ss-dot" /> {isUp ? 'up' : 'down'}
                  </span>
                )}
              </div>
              <p>{svc.role}</p>
              <div className="ss-svc__meta">
                {svc.meta.map((m) => (
                  <span key={m}>{m}</span>
                ))}
              </div>
              <div className="ss-svc__foot">
                <span className="ss-subtle">{svc.key ? 'health check latency' : 'serving this page'}</span>
                {s ? (
                  <span className="ss-latency">
                    <i>
                      <b style={{ width: `${Math.max(6, (s.latencyMs / maxLatency) * 100)}%` }} />
                    </i>
                    {s.latencyMs} ms
                  </span>
                ) : (
                  <span className="ss-latency">
                    <Icon name="check" size={14} /> 200 OK
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
