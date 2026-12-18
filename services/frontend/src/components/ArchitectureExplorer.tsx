'use client';

import { useEffect, useMemo, useState } from 'react';
import { useHealth } from '@/lib/useHealth';
import { Icon, type IconName } from './Icon';

type Kind = 'edge' | 'app' | 'svc' | 'data' | 'aws' | 'user';

interface Node {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sub: string;
  kind: Kind;
  /** Key in /api/health `services`, for the live status dot. */
  health?: string;
}

const NODES: Node[] = [
  { id: 'users', x: 14, y: 250, w: 120, h: 60, label: 'Shopper', sub: 'web browser', kind: 'user' },
  { id: 'ingress', x: 190, y: 250, w: 130, h: 60, label: 'Ingress NGINX', sub: 'Elastic IP · :80', kind: 'edge' },
  { id: 'frontend', x: 360, y: 150, w: 140, h: 56, label: 'frontend', sub: 'Next.js · :3000', kind: 'app' },
  { id: 'gateway', x: 360, y: 350, w: 140, h: 56, label: 'api-gateway', sub: 'JWT · rate limit', kind: 'app', health: 'api-gateway' },
  { id: 'redis', x: 360, y: 455, w: 140, h: 50, label: 'redis', sub: 'carts · delivery log', kind: 'data' },
  { id: 'auth', x: 560, y: 66, w: 150, h: 50, label: 'auth-service', sub: 'accounts · roles · addresses', kind: 'svc', health: 'auth' },
  { id: 'product', x: 560, y: 140, w: 150, h: 50, label: 'product-service', sub: 'catalogue · stock · sales', kind: 'svc', health: 'product' },
  { id: 'cart', x: 560, y: 214, w: 150, h: 50, label: 'cart-service', sub: 'baskets', kind: 'svc', health: 'cart' },
  { id: 'order', x: 560, y: 288, w: 150, h: 50, label: 'order-service', sub: 'fulfilment · PDF receipts', kind: 'svc', health: 'order' },
  { id: 'payment', x: 560, y: 362, w: 150, h: 50, label: 'payment-service', sub: 'card auth', kind: 'svc', health: 'payment' },
  { id: 'notification', x: 560, y: 436, w: 150, h: 50, label: 'notification-svc', sub: 'e-mail · alerts', kind: 'svc', health: 'notification' },
  { id: 'admin', x: 14, y: 572, w: 120, h: 56, label: 'Store admin', sub: 'admin console', kind: 'user' },
  { id: 'adminIngress', x: 200, y: 572, w: 130, h: 56, label: 'Admin ingress', sub: 'own Elastic IP · :80', kind: 'edge' },
  { id: 'adminPortal', x: 360, y: 572, w: 140, h: 56, label: 'admin-portal', sub: 'Next.js console', kind: 'app' },
  { id: 'adminService', x: 560, y: 572, w: 150, h: 56, label: 'admin-service', sub: 'RBAC · audit · fan-out', kind: 'app' },
  { id: 'rds', x: 800, y: 66, w: 176, h: 66, label: 'Amazon RDS', sub: 'PostgreSQL · private subnet', kind: 'aws' },
  { id: 's3', x: 800, y: 156, w: 176, h: 56, label: 'Amazon S3', sub: 'product photos · private', kind: 'aws' },
  { id: 'secrets', x: 800, y: 236, w: 176, h: 56, label: 'Secrets Manager', sub: 'JWT · DB · Redis creds', kind: 'aws' },
  { id: 'ses', x: 800, y: 318, w: 176, h: 56, label: 'Amazon SES', sub: 'customer e-mail', kind: 'aws' },
  { id: 'sns', x: 800, y: 404, w: 176, h: 56, label: 'Amazon SNS', sub: 'ops alerts', kind: 'aws' },
];

const EDGES: Record<string, string> = {
  'u-ing': 'M134 280 L190 280',
  'ing-fe': 'M320 270 C342 270 338 178 360 178',
  'ing-gw': 'M320 290 C342 290 338 378 360 378',
  'gw-auth': 'M500 372 C532 372 528 91 560 91',
  'gw-product': 'M500 375 C532 375 528 165 560 165',
  'gw-cart': 'M500 378 C532 378 528 239 560 239',
  'gw-order': 'M500 381 C532 381 528 313 560 313',
  'cart-redis': 'M560 246 C524 246 536 480 500 480',
  'cart-product': 'M710 234 C736 234 736 170 710 170',
  'order-cart': 'M710 308 C740 308 740 244 710 244',
  'order-payment': 'M710 318 C740 318 740 382 710 382',
  'order-notification': 'M710 322 C762 322 762 456 710 456',
  'order-product': 'M710 296 C752 296 752 182 710 182',
  'auth-rds': 'M710 86 C758 86 752 90 800 90',
  'product-rds': 'M710 160 C758 160 752 104 800 104',
  'order-rds': 'M710 300 C778 300 770 118 800 118',
  'product-s3': 'M710 176 C758 176 752 184 800 184',
  'notification-ses': 'M710 456 C762 456 752 346 800 346',
  'notification-sns': 'M710 470 C762 470 752 432 800 432',
  'notification-redis': 'M560 476 C536 476 530 494 500 494',
  'secrets-k8s': 'M800 264 L742 264',
  'a-ing': 'M134 600 L200 600',
  'aing-portal': 'M330 592 L360 592',
  'aing-adm': 'M330 612 C346 612 344 644 380 644 L536 644 C552 644 548 612 560 612',
  'adm-auth': 'M560 584 C540 584 544 106 560 106',
  'adm-product': 'M560 588 C542 588 546 180 560 180',
  'adm-order': 'M560 592 C544 592 548 328 560 328',
  'adm-notification': 'M560 596 C546 596 548 478 560 478',
  'tooling-k8s': 'M455 704 L455 666',
};

interface Hop {
  title: string;
  body: string;
  edges: string[];
}

interface Journey {
  id: string;
  label: string;
  icon: IconName;
  summary: string;
  hops: Hop[];
}

const JOURNEYS: Journey[] = [
  {
    id: 'overview',
    label: 'Overview',
    icon: 'layers',
    summary: 'Every component and every connection in the running system.',
    hops: [
      { title: 'Edge', body: 'The storefront Ingress NGINX on its Elastic IP routes / to the frontend and /api to the gateway.', edges: ['u-ing', 'ing-fe', 'ing-gw'] },
      { title: 'Gateway', body: 'The api-gateway is the only public API. It verifies the session JWT, rate-limits requests and proxies to internal services.', edges: ['gw-auth', 'gw-product', 'gw-cart', 'gw-order'] },
      { title: 'Service mesh of calls', body: 'Services call each other over ClusterIP DNS with a shared internal token, so pods can’t be called directly from outside the cluster.', edges: ['cart-product', 'order-cart', 'order-payment', 'order-notification'] },
      { title: 'Data', body: 'Each service owns its schema in RDS PostgreSQL. Product photos live in a private S3 bucket, baskets in Redis, and customer e-mail goes out through Amazon SES.', edges: ['auth-rds', 'product-rds', 'order-rds', 'product-s3', 'cart-redis', 'notification-ses', 'notification-sns'] },
      { title: 'Admin plane', body: 'The back office runs on its own EC2 node with its own Elastic IP and ingress controller. admin-service checks the ADMIN role on every call and audit-logs every change.', edges: ['a-ing', 'aing-portal', 'aing-adm', 'adm-auth', 'adm-product', 'adm-order', 'adm-notification'] },
      { title: 'Platform', body: 'Jenkins deploys from the tooling host, and credentials are synced from Secrets Manager into a Kubernetes Secret.', edges: ['tooling-k8s', 'secrets-k8s'] },
    ],
  },
  {
    id: 'browse',
    label: 'Browse catalogue',
    icon: 'grid',
    summary: 'GET / and GET /api/products: a public, read-only path.',
    hops: [
      { title: 'Shopper → Ingress', body: 'The request reaches the cluster on its Elastic IP.', edges: ['u-ing'] },
      { title: 'Ingress → frontend', body: 'Next.js serves the storefront page with strict security headers.', edges: ['ing-fe'] },
      { title: 'Browser → api-gateway', body: 'The page calls GET /api/products through the same ingress.', edges: ['u-ing', 'ing-gw'] },
      { title: 'gateway → product-service', body: 'The catalogue is a public route, so no session is needed. The request is traced with an id and timed in Prometheus.', edges: ['gw-product'] },
      { title: 'product-service → RDS', body: 'Prisma queries the catalog schema in PostgreSQL.', edges: ['product-rds'] },
    ],
  },
  {
    id: 'signin',
    label: 'Sign in',
    icon: 'lock',
    summary: 'POST /api/auth/login: credentials in, a signed session out.',
    hops: [
      { title: 'Shopper → api-gateway', body: 'Login attempts are rate-limited per client to slow down brute-force attacks.', edges: ['u-ing', 'ing-gw'] },
      { title: 'gateway → auth-service', body: 'Credentials go to auth-service over the internal network only.', edges: ['gw-auth'] },
      { title: 'auth-service → RDS', body: 'The password is checked against a bcrypt hash in the auth schema.', edges: ['auth-rds'] },
      { title: 'Session issued', body: 'The gateway sets a signed JWT in an httpOnly, SameSite=Strict cookie, so page JavaScript can never read it.', edges: ['ing-gw', 'u-ing'] },
    ],
  },
  {
    id: 'cart',
    label: 'Add to cart',
    icon: 'bag',
    summary: 'POST /api/cart: an authenticated write.',
    hops: [
      { title: 'Shopper → api-gateway', body: 'The browser sends the session cookie automatically.', edges: ['u-ing', 'ing-gw'] },
      { title: 'gateway → cart-service', body: 'The JWT is verified and any spoofed x-user-id headers are stripped. The trusted user id is added together with an internal token.', edges: ['gw-cart'] },
      { title: 'cart → product-service', body: 'Price, discount, stock and status always come from the catalogue, never from the browser. Sold-out products are refused.', edges: ['cart-product'] },
      { title: 'cart → redis', body: 'The basket is stored in password-protected Redis inside the cluster.', edges: ['cart-redis'] },
    ],
  },
  {
    id: 'checkout',
    label: 'Checkout',
    icon: 'card',
    summary: 'POST /api/orders: the checkout saga across four services.',
    hops: [
      { title: 'Shopper → order-service', body: 'The authenticated checkout request, with the delivery address, is routed by the gateway.', edges: ['u-ing', 'ing-gw', 'gw-order'] },
      { title: 'Snapshot the cart', body: 'order-service reads the cart with server-side, discounted prices and refuses unavailable items.', edges: ['order-cart'] },
      { title: 'Persist PENDING', body: 'The order is written to the orders schema before any money moves.', edges: ['order-rds'] },
      { title: 'Charge', body: 'payment-service authorises the card (test cards only, numbers are never stored).', edges: ['order-payment'] },
      { title: 'PAID, reserve stock, clear the cart', body: 'The order is marked PAID with the card brand and last 4 digits for the receipt, stock is decremented atomically and the cart is emptied.', edges: ['order-rds', 'order-product', 'order-cart'] },
      { title: 'E-mail the customer', body: 'notification-service sends the confirmation to the shopper through Amazon SES (best-effort, never fails the order) and logs the delivery.', edges: ['order-notification', 'notification-ses', 'notification-redis'] },
    ],
  },
  {
    id: 'admin',
    label: 'Admin ships an order',
    icon: 'truck',
    summary: 'PATCH /api/admin/orders/:id/status on the separate admin address.',
    hops: [
      { title: 'Admin → admin ingress', body: 'The console lives on a different EC2 instance and Elastic IP. The storefront address answers 404 for /api/admin.', edges: ['a-ing'] },
      { title: 'admin-portal', body: 'The Next.js console is served from pods pinned to the tainted admin node.', edges: ['aing-portal'] },
      { title: 'admin-service', body: 'Verifies the session JWT and the ADMIN role on every request, then writes an audit log entry.', edges: ['aing-adm'] },
      { title: 'admin-service → order-service', body: 'The fulfilment state machine allows only valid moves (e.g. Paid → Shipped) and records who did it.', edges: ['adm-order', 'order-rds'] },
      { title: 'E-mail the customer', body: 'The new status, tracking number and note are e-mailed to the shopper through Amazon SES, and their order page updates.', edges: ['order-notification', 'notification-ses'] },
    ],
  },
];

type Style = { fill: string; stroke: string; text: string; sub: string; tag: string };

const KIND_STYLE: Record<Kind, Style> = {
  user: { fill: '#ffffff', stroke: '#d0d5dd', text: '#101828', sub: '#475467', tag: '#98a2b3' },
  edge: { fill: '#f2f5fb', stroke: '#a9b8d6', text: '#13254d', sub: '#344054', tag: '#13254d' },
  app: { fill: '#13254d', stroke: '#0a1630', text: '#ffffff', sub: '#dfe6f5', tag: '#f26b1d' },
  svc: { fill: '#ffffff', stroke: '#d0d5dd', text: '#101828', sub: '#475467', tag: '#13254d' },
  data: { fill: '#fef3f2', stroke: '#fecdca', text: '#912018', sub: '#b42318', tag: '#f04438' },
  aws: { fill: '#fff8f2', stroke: '#fbc8a4', text: '#7a2e0a', sub: '#93370d', tag: '#f26b1d' },
};

/**
 * Nodes outside the highlighted journey: a quiet, light style that keeps every
 * label readable (no translucent dark boxes with faded white text).
 */
const MUTED: Style = { fill: '#f9fafb', stroke: '#e4e7ec', text: '#344054', sub: '#475467', tag: '#d0d5dd' };

/** Which nodes an edge touches (derived from the edge id: "<from>-<to>"). */
const EDGE_NODES: Record<string, string[]> = {
  'u-ing': ['users', 'ingress'],
  'ing-fe': ['ingress', 'frontend'],
  'ing-gw': ['ingress', 'gateway'],
  'gw-auth': ['gateway', 'auth'],
  'gw-product': ['gateway', 'product'],
  'gw-cart': ['gateway', 'cart'],
  'gw-order': ['gateway', 'order'],
  'cart-redis': ['cart', 'redis'],
  'cart-product': ['cart', 'product'],
  'order-cart': ['order', 'cart'],
  'order-payment': ['order', 'payment'],
  'order-notification': ['order', 'notification'],
  'auth-rds': ['auth', 'rds'],
  'product-rds': ['product', 'rds'],
  'order-rds': ['order', 'rds'],
  'notification-sns': ['notification', 'sns'],
  'notification-ses': ['notification', 'ses'],
  'notification-redis': ['notification', 'redis'],
  'order-product': ['order', 'product'],
  'product-s3': ['product', 's3'],
  'secrets-k8s': ['secrets'],
  'tooling-k8s': ['tooling'],
  'a-ing': ['admin', 'adminIngress'],
  'aing-portal': ['adminIngress', 'adminPortal'],
  'aing-adm': ['adminIngress', 'adminService'],
  'adm-auth': ['adminService', 'auth'],
  'adm-product': ['adminService', 'product'],
  'adm-order': ['adminService', 'order'],
  'adm-notification': ['adminService', 'notification'],
};

/** The official AWS mark: "aws" wordmark with the smile arrow. */
function AwsLogo({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} aria-label="AWS">
      <rect x={-6} y={-4} width={52} height={30} rx={7} fill="#232f3e" />
      <text x={20} y={14} textAnchor="middle" fontSize={14} fontWeight={800} fill="#ffffff" fontFamily="Arial, Helvetica, sans-serif" letterSpacing="-0.02em">
        aws
      </text>
      <path d="M6 18.5 Q20 25 34 18.5" fill="none" stroke="#ff9900" strokeWidth={2.4} strokeLinecap="round" />
      <path d="M30.5 16.4 L35 18.2 L32.6 22.2" fill="none" stroke="#ff9900" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

const TOOLS = ['Jenkins', 'SonarQube', 'Trivy', 'Registry', 'Prometheus', 'Grafana', 'Loki'];
const HOP_MS = 2200;

export function ArchitectureExplorer() {
  const [journeyId, setJourneyId] = useState('overview');
  const [hop, setHop] = useState(0);
  const health = useHealth();
  const journey = JOURNEYS.find((j) => j.id === journeyId) ?? JOURNEYS[0];

  useEffect(() => {
    setHop(0);
  }, [journeyId]);

  useEffect(() => {
    const t = setInterval(() => setHop((h) => (h + 1) % journey.hops.length), HOP_MS);
    return () => clearInterval(t);
  }, [journey]);

  const focused = journey.id !== 'overview';
  const onEdges = useMemo(() => new Set(journey.hops.flatMap((h) => h.edges)), [journey]);
  const currentEdges = useMemo(() => new Set(journey.hops[hop]?.edges ?? []), [journey, hop]);
  const onNodes = useMemo(() => new Set([...onEdges].flatMap((e) => EDGE_NODES[e] ?? [])), [onEdges]);
  const animatedEdges = focused ? [...onEdges] : [...currentEdges];

  const statusColor = (n: Node) => {
    if (!n.health) return null;
    const s = health?.services[n.health]?.status;
    return s === 'up' ? '#12b76a' : s === 'down' ? '#f04438' : '#d0d5dd';
  };

  return (
    <div>
      <div className="ss-tabs" role="tablist" aria-label="Request journeys">
        {JOURNEYS.map((j) => (
          <button type="button" key={j.id} role="tab" aria-selected={j.id === journeyId} className="ss-tab" onClick={() => setJourneyId(j.id)}>
            <Icon name={j.icon} size={15} /> {j.label}
          </button>
        ))}
      </div>

      <div className="ss-explorer">
        <div className={`ss-card ss-topo ${focused ? 'is-focused' : ''}`}>
          <svg viewBox="0 0 990 776" role="img" aria-labelledby="topo-title topo-desc">
            <title id="topo-title">SecureShop deployment topology on AWS</title>
            <desc id="topo-desc">
              Shoppers reach an Ingress on a Kubernetes cluster. The frontend and API gateway route to six microservices backed by
              Amazon RDS, Amazon S3, Redis, Amazon SES and Amazon SNS. Admins use a separate admin node with its own Elastic IP and
              ingress, running admin-portal and admin-service. A tooling host runs Jenkins, SonarQube, Trivy, a registry and monitoring.
            </desc>
            <defs>
              <linearGradient id="pkt" x1="0" x2="1">
                <stop offset="0" stopColor="#f26b1d" />
                <stop offset="1" stopColor="#13254d" />
              </linearGradient>
              <filter id="soft" x="-20%" y="-20%" width="140%" height="160%">
                <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#101828" floodOpacity="0.07" />
              </filter>
              {Object.entries(EDGES).map(([id, d]) => (
                <path key={id} id={`e-${id}`} d={d} />
              ))}
            </defs>

            {/* boundaries */}
            <rect x={150} y={10} width={834} height={670} rx={18} fill="#fcfcfb" stroke="#98a2b3" strokeDasharray="6 6" />
            <AwsLogo x={170} y={14} />
            <text x={226} y={31} fontSize={12} fontWeight={700} fill="#232f3e" letterSpacing="0.05em">
              us-east-1 · VPC
            </text>
            <rect x={172} y={44} width={570} height={622} rx={16} fill="#f7f9fc" stroke="#a9b8d6" />
            <text x={190} y={64} fontSize={11.5} fontWeight={700} fill="#13254d" letterSpacing="0.04em">
              KUBERNETES · kubeadm · control plane + 2 workers + admin node
            </text>
            <rect x={186} y={532} width={542} height={124} rx={14} fill="#fff8f2" stroke="#f26b1d" strokeDasharray="5 5" />
            <text x={200} y={553} fontSize={11} fontWeight={800} fill="#93370d" letterSpacing="0.05em">
              ADMIN NODE · separate EC2 + Elastic IP · tainted for admin pods only
            </text>

            {/* edges */}
            {Object.keys(EDGES).map((id) => {
              const on = onEdges.has(id) || !focused;
              return (
                <g key={id} className={`edge ${on ? 'is-on' : ''}`}>
                  <path
                    d={EDGES[id]}
                    style={
                      currentEdges.has(id)
                        ? { stroke: '#f26b1d', strokeWidth: 3 }
                        : id === 'secrets-k8s' || id === 'tooling-k8s' || id.startsWith('adm-')
                          ? { strokeDasharray: '4 5' }
                          : undefined
                    }
                  />
                </g>
              );
            })}

            {/* moving packets */}
            {animatedEdges.map((id, k) => (
              <circle key={`${journeyId}-${id}`} r={currentEdges.has(id) ? 5.5 : 4} fill={currentEdges.has(id) ? '#f26b1d' : 'url(#pkt)'}>
                <animateMotion dur={currentEdges.has(id) ? '1.1s' : '1.9s'} repeatCount="indefinite" begin={`${(k % 5) * 0.25}s`}>
                  <mpath href={`#e-${id}`} />
                </animateMotion>
              </circle>
            ))}

            {/* nodes */}
            {NODES.map((n) => {
              const on = !focused || onNodes.has(n.id);
              const s = on ? KIND_STYLE[n.kind] : MUTED;
              const dot = statusColor(n);
              return (
                <g key={n.id} className={`node ${on ? 'is-on' : ''}`} filter="url(#soft)">
                  <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={12} fill={s.fill} stroke={s.stroke} strokeWidth={1.4} />
                  <rect x={n.x} y={n.y + 12} width={3} height={n.h - 24} rx={1.5} fill={s.tag} />
                  <text x={n.x + 14} y={n.y + n.h / 2 - 3} fontSize={13} fontWeight={700} fill={s.text} fontFamily="var(--display)">
                    {n.label}
                  </text>
                  <text x={n.x + 14} y={n.y + n.h / 2 + 13} fontSize={10.5} fill={s.sub}>
                    {n.sub}
                  </text>
                  {dot && (
                    <circle cx={n.x + n.w - 12} cy={n.y + 12} r={4.5} fill={dot}>
                      <title>{health?.services[n.health ?? '']?.status ?? 'unknown'}</title>
                    </circle>
                  )}
                </g>
              );
            })}

            {/* tooling host */}
            <g className={`node ${!focused ? 'is-on' : ''}`}>
              <rect x={14} y={704} width={970} height={62} rx={14} fill="#f2f5fb" stroke="#c9d3e8" />
              <text x={32} y={729} fontSize={11.5} fontWeight={700} fill="#13254d" letterSpacing="0.05em">
                TOOLING HOST
              </text>
              <text x={32} y={747} fontSize={10.5} fill="#475467">
                Elastic IP · NGINX proxy
              </text>
              {TOOLS.map((t, i) => (
                <g key={t}>
                  <rect x={190 + i * 112} y={718} width={102} height={34} rx={9} fill="#ffffff" stroke="#d0d5dd" />
                  <text x={241 + i * 112} y={739} textAnchor="middle" fontSize={12} fontWeight={600} fill="#13254d">
                    {t}
                  </text>
                </g>
              ))}
            </g>
            <text x={466} y={696} fontSize={10.5} fill="#475467">
              deploy · scrape metrics · ship logs
            </text>
          </svg>
          <div className="ss-legend">
            <span>
              <i style={{ background: '#13254d' }} /> Edge &amp; gateway
            </span>
            <span>
              <i style={{ background: '#fff', border: '1px solid #d0d5dd' }} /> Microservice (2–3 pods)
            </span>
            <span>
              <i style={{ background: '#f04438' }} /> In-cluster data
            </span>
            <span>
              <i style={{ background: '#f26b1d' }} /> AWS managed
            </span>
            <span>
              <i style={{ background: '#fff8f2', border: '1px dashed #f26b1d' }} /> Admin node (own IP)
            </span>
            <span>
              <i style={{ background: '#12b76a', borderRadius: '50%' }} /> Live health
            </span>
          </div>
        </div>

        <aside className="ss-card ss-journey" aria-live="polite">
          <span className="ss-eyebrow">
            <Icon name={journey.icon} size={14} /> {journey.label}
          </span>
          <p className="ss-muted" style={{ margin: '6px 0 0', fontSize: 14 }}>
            {journey.summary}
          </p>
          <ol>
            {journey.hops.map((h, i) => (
              <li key={h.title} className={i === hop ? 'is-active' : ''} onMouseEnter={() => setHop(i)}>
                <span>
                  <strong>{h.title}</strong>
                  {h.body}
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}
