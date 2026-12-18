'use client';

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

const SERVICES: ServiceInfo[] = [
  {
    name: 'frontend',
    icon: 'grid',
    tone: '',
    role: 'Next.js storefront. Server-rendered pages with strict security headers.',
    meta: [':3000', 'Next.js 16', 'HPA 2→4'],
  },
  {
    name: 'api-gateway',
    key: 'api-gateway',
    icon: 'shield-check',
    tone: '',
    role: 'The only public API. Handles JWT sessions, rate limiting and header sanitising, and proxies to services.',
    meta: [':8080', 'Express', 'HPA 2→4'],
  },
  {
    name: 'auth-service',
    key: 'auth',
    icon: 'lock',
    tone: 'ss-icon-tile--teal',
    role: 'Sign-up and sign-in. Stores bcrypt password hashes and issues signed tokens.',
    meta: [':3001', 'Postgres · auth', 'Prisma'],
  },
  {
    name: 'product-service',
    key: 'product',
    icon: 'package',
    tone: 'ss-icon-tile--teal',
    role: 'The product catalogue: search, categories and the source of truth for prices and stock.',
    meta: [':3002', 'Postgres · catalog', 'Prisma'],
  },
  {
    name: 'cart-service',
    key: 'cart',
    icon: 'bag',
    tone: 'ss-icon-tile--amber',
    role: 'Per-user baskets. Prices are re-read from product-service on every change.',
    meta: [':3003', 'Redis', 'HPA 2→3'],
  },
  {
    name: 'order-service',
    key: 'order',
    icon: 'list',
    tone: 'ss-icon-tile--amber',
    role: 'Runs the checkout saga: snapshot the cart, persist the order, charge, clear the cart, notify.',
    meta: [':3004', 'Postgres · orders', 'Prisma'],
  },
  {
    name: 'payment-service',
    key: 'payment',
    icon: 'card',
    tone: '',
    role: 'Card authorisation simulator: Luhn and expiry checks, and declines on demand. Card numbers are never stored.',
    meta: [':3005', 'stateless', 'HPA 2→3'],
  },
  {
    name: 'notification-service',
    key: 'notification',
    icon: 'bell',
    tone: 'ss-icon-tile--teal',
    role: 'Order confirmations published to Amazon SNS. Best-effort and never blocks checkout.',
    meta: [':3006', 'Amazon SNS', 'HPA 2→3'],
  },
];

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
          return (
            <article key={svc.name} className="ss-card ss-card--hover ss-svc" data-testid="service-card">
              <div className="ss-svc__top">
                <span className={`ss-icon-tile ${svc.tone}`}>
                  <Icon name={svc.icon} size={19} />
                </span>
                <span className="ss-svc__name">{svc.name}</span>
                <span className="ss-spacer" />
                <span className={`ss-badge ${isUp ? 'ss-badge--ok' : 'ss-badge--bad'}`}>
                  <span className="ss-dot" /> {isUp ? 'up' : 'down'}
                </span>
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
