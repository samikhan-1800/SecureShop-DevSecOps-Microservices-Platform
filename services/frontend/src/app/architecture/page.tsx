import type { Metadata } from 'next';
import { HealthBoard } from '@/components/HealthBoard';

export const metadata: Metadata = { title: 'System architecture' };

// Reads runtime env (tooling URL, build SHA) injected by the deploy step.
export const dynamic = 'force-dynamic';

const STAGES = [
  'Lint & unit tests',
  'SonarQube quality gate',
  'DB migration dry-run',
  'Build image',
  'Trivy scan',
  'Push to registry',
  'Migrate RDS',
  'Rolling deploy',
  'Playwright E2E',
  'Auto-rollback on failure',
  'Notify',
];

const SERVICES = ['auth', 'product', 'cart', 'order', 'payment', 'notification'];

function Topology() {
  const box = (x: number, y: number, w: number, h: number, label: string, sub?: string, fill = '#fff') => (
    <g key={`${label}-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} rx={10} fill={fill} stroke="#16131c" strokeWidth={1.5} />
      <text x={x + w / 2} y={y + (sub ? h / 2 - 3 : h / 2 + 5)} textAnchor="middle" fontSize={14} fontWeight={700} fill="#16131c">
        {label}
      </text>
      {sub && (
        <text x={x + w / 2} y={y + h / 2 + 14} textAnchor="middle" fontSize={11} fill="#5b5566">
          {sub}
        </text>
      )}
    </g>
  );
  const arrow = (x1: number, y1: number, x2: number, y2: number, dashed = false) => (
    <line
      key={`${x1}-${y1}-${x2}-${y2}`}
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke="#16131c"
      strokeWidth={1.5}
      strokeDasharray={dashed ? '5 4' : undefined}
      markerEnd="url(#arrow)"
    />
  );

  return (
    <svg viewBox="0 0 960 470" role="img" aria-labelledby="topo-title">
      <title id="topo-title">SecureShop deployment topology on AWS</title>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="#16131c" />
        </marker>
      </defs>
      <rect x={1} y={1} width={958} height={468} rx={16} fill="#faf7f2" stroke="#d9d2c7" strokeDasharray="6 5" />
      <text x={20} y={26} fontSize={12} fontWeight={700} fill="#5b5566">
        AWS us-east-1 · VPC
      </text>

      {box(20, 50, 150, 54, 'Users', 'browser')}
      {arrow(170, 77, 238, 77)}

      <rect x={240} y={40} width={500} height={300} rx={14} fill="#fff4ef" stroke="#ff6b4a" strokeWidth={1.5} />
      <text x={256} y={62} fontSize={12} fontWeight={700} fill="#c2410c">
        Kubernetes (kubeadm) · 1 control plane + 2 workers
      </text>
      {box(260, 74, 150, 50, 'Ingress NGINX', 'Elastic IP')}
      {arrow(410, 99, 448, 99)}
      {box(450, 74, 130, 50, 'frontend', 'Next.js')}
      {box(590, 74, 130, 50, 'api-gateway', 'JWT · rate limit')}
      {arrow(335, 124, 655, 150, true)}
      {SERVICES.map((s, i) => box(260 + (i % 3) * 157, 160 + Math.floor(i / 3) * 62, 145, 50, s, 'x2 replicas'))}
      {box(260, 286, 145, 40, 'redis', undefined, '#fde68a')}
      <text x={420} y={312} fontSize={11} fill="#5b5566">
        HPA · podAntiAffinity · PDB on every service
      </text>

      {box(780, 160, 160, 60, 'RDS PostgreSQL', 'db.t3.micro · private', '#dbeafe')}
      {arrow(740, 210, 778, 195)}
      {box(780, 250, 160, 50, 'Amazon SNS', 'order e-mails', '#dcfce7')}
      {arrow(740, 270, 778, 275)}
      {box(780, 60, 160, 60, 'Secrets Manager', 'secureshop/platform', '#ede9fe')}

      <rect x={20} y={360} width={920} height={96} rx={14} fill="#16131c" />
      <text x={36} y={384} fontSize={12} fontWeight={700} fill="#ffb4a3">
        Tooling host (Elastic IP) · NGINX reverse proxy
      </text>
      {['Jenkins', 'SonarQube', 'Trivy', 'Registry', 'Prometheus', 'Grafana', 'Loki'].map((t, i) => (
        <g key={t}>
          <rect x={36 + i * 128} y={396} width={116} height={44} rx={8} fill="#2a2533" />
          <text x={94 + i * 128} y={423} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fff">
            {t}
          </text>
        </g>
      ))}
      {arrow(490, 358, 490, 342)}
      <text x={500} y={354} fontSize={11} fill="#5b5566">
        deploy · scrape metrics · ship logs
      </text>
    </svg>
  );
}

export default function ArchitecturePage() {
  const tooling = (process.env.TOOLING_URL ?? '').replace(/\/$/, '');
  const version = process.env.APP_VERSION ?? 'dev';
  const tools = [
    { name: 'Jenkins', path: '/jenkins/', desc: 'CI/CD pipelines for all 8 services' },
    { name: 'SonarQube', path: '/sonarqube/', desc: 'Code quality & security gate' },
    { name: 'Grafana', path: '/grafana/', desc: 'Service, cluster, RDS and log dashboards' },
    { name: 'Prometheus', path: '/prometheus/', desc: 'Raw metrics and alert rules' },
  ];

  return (
    <div className="ss-arch" data-testid="architecture">
      <header>
        <span className="ss-eyebrow">Under the hood</span>
        <h1 className="ss-display">System architecture</h1>
        <p className="ss-lead">
          Eight microservices on a self-managed Kubernetes cluster, provisioned by Terraform, configured by Ansible and shipped by
          Jenkins. You are looking at build <span className="ss-mono">{version.slice(0, 7)}</span>.
        </p>
      </header>

      <section className="ss-card ss-diagram">
        <Topology />
      </section>

      <section className="ss-stack">
        <h2 className="ss-h2">Live service health</h2>
        <HealthBoard />
      </section>

      <section className="ss-stack">
        <h2 className="ss-h2">DevSecOps tooling</h2>
        {tooling ? (
          <div className="ss-tools">
            {tools.map((t) => (
              <a key={t.name} className="ss-card ss-tool" href={`${tooling}${t.path}`} target="_blank" rel="noreferrer" data-testid="tool-link">
                <strong>{t.name} ↗</strong>
                <span className="ss-muted">{t.desc}</span>
              </a>
            ))}
          </div>
        ) : (
          <p className="ss-muted">Tooling links appear once the platform is deployed.</p>
        )}
      </section>

      <section className="ss-stack">
        <h2 className="ss-h2">Every push runs this pipeline</h2>
        <ol className="ss-pipeline">
          {STAGES.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
