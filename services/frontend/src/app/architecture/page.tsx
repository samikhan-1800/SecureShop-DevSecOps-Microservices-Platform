import type { Metadata } from 'next';
import { ArchitectureExplorer } from '@/components/ArchitectureExplorer';
import { HealthBoard } from '@/components/HealthBoard';
import { Icon, type IconName } from '@/components/Icon';
import { Lottie } from '@/components/Lottie';
import { PipelineFlow } from '@/components/PipelineFlow';

export const metadata: Metadata = { title: 'System architecture' };

// Reads runtime env (tooling URL, build SHA) injected by the deploy step.
export const dynamic = 'force-dynamic';

const K8S: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'refresh',
    title: 'Zero-downtime rolling updates',
    body: 'maxUnavailable 0, maxSurge 1. A new pod has to pass its readiness probe before an old one is removed.',
  },
  {
    icon: 'activity',
    title: 'Horizontal autoscaling',
    body: 'Every Deployment has an HPA (2 → 3–4 pods) that scales on CPU, fed by metrics-server.',
  },
  {
    icon: 'server',
    title: 'Spread across nodes',
    body: 'Pod anti-affinity puts replicas on different workers, so a node can fail without an outage (see the chaos demo).',
  },
  {
    icon: 'shield',
    title: 'Disruption budgets',
    body: 'A PodDisruptionBudget (minAvailable 1) keeps every service up during node drains and upgrades.',
  },
  {
    icon: 'lock',
    title: 'Least-privilege pods',
    body: 'Pods run as non-root with the RuntimeDefault seccomp profile and no service-account token. Jenkins deploys through a scoped RBAC role.',
  },
  {
    icon: 'gauge',
    title: 'Observable by default',
    body: 'Every service exposes /metrics for Prometheus. Alloy ships pod logs to Loki, and Grafana shows services, the cluster and RDS.',
  },
];

const IAC: { icon: IconName; tool: string; body: string }[] = [
  { icon: 'cloud', tool: 'Terraform', body: 'Builds the VPC, EC2 nodes (plus a dedicated admin node with its own Elastic IP), RDS, the S3 media bucket, IAM for SES/S3/SNS, Secrets Manager and the power schedule. State lives in a versioned, encrypted S3 bucket with a DynamoDB lock.' },
  { icon: 'terminal', tool: 'Ansible', body: 'Bootstraps kubeadm, joins and taints the admin node, installs both ingress controllers and the monitoring agents, then Jenkins, SonarQube, the registry and Grafana.' },
  { icon: 'git', tool: 'Jenkins', body: 'A multibranch job per service, all using one versioned shared-library pipeline.' },
  { icon: 'eye', tool: 'Observe', body: 'Prometheus, Loki and Grafana with alert rules for service and node outages, error rates, latency and disk space.' },
];

export default function ArchitecturePage() {
  const tooling = (process.env.TOOLING_URL ?? '').replace(/\/$/, '');
  const version = process.env.APP_VERSION ?? 'dev';
  const adminUrl = /^https?:\/\/[^/]+/.test(process.env.ADMIN_URL ?? '') ? (process.env.ADMIN_URL as string).replace(/\/$/, '') : '';
  const tools: { name: string; path: string; desc: string; icon: IconName; brand: string }[] = [
    { name: 'Jenkins', path: '/jenkins/', desc: 'Multibranch CI/CD pipelines for all 10 services', icon: 'git', brand: 'jenkins' },
    { name: 'SonarQube', path: '/sonarqube/', desc: 'Static analysis and the quality gate', icon: 'gauge', brand: 'sonar' },
    { name: 'Grafana', path: '/grafana/', desc: 'Service, cluster, RDS and log dashboards', icon: 'activity', brand: 'grafana' },
    { name: 'Prometheus', path: '/prometheus/', desc: 'Metrics, targets and alert rules', icon: 'zap', brand: 'prometheus' },
  ];

  return (
    <div className="ss-arch" data-testid="architecture">
      <section className="ss-arch-hero">
        <div className="ss-container ss-arch-hero__grid">
          <div className="ss-stack" style={{ gap: 20 }}>
            <span className="ss-eyebrow">
              <Icon name="layers" size={14} /> Under the hood
            </span>
            <h1 className="ss-display">
              From <span className="ss-gradient-text">git push</span> to production, automatically.
            </h1>
            <p className="ss-lead">
              Ten microservices on a self-managed Kubernetes cluster, provisioned by Terraform, configured by Ansible and
              shipped by Jenkins. Every change is tested, scanned and verified in a real browser before users see it. You are
              looking at build <span className="ss-kbd">{version.slice(0, 7)}</span>.
            </p>
            <div className="ss-arch-stats">
              <div>
                <strong>10</strong>
                <span>microservices</span>
              </div>
              <div>
                <strong>12</strong>
                <span>pipeline stages</span>
              </div>
              <div>
                <strong>4</strong>
                <span>Kubernetes nodes</span>
              </div>
              <div>
                <strong>0</strong>
                <span>manual deploy steps</span>
              </div>
            </div>
          </div>
          <Lottie name="shield" className="ss-arch-hero__anim" label="Animated security shield" />
        </div>
      </section>

      <nav className="ss-arch-nav" aria-label="Architecture sections">
        <div className="ss-container">
          <a href="#pipeline">CI/CD pipeline</a>
          <a href="#topology">Topology &amp; data flow</a>
          <a href="#services">Microservices</a>
          <a href="#kubernetes">Kubernetes</a>
          <a href="#iac">Infrastructure as code</a>
          <a href="#tooling">Tooling</a>
        </div>
      </nav>

      <div className="ss-container">
        <section id="pipeline" className="ss-arch-section">
          <div className="ss-section__head">
            <div>
              <span className="ss-eyebrow">01 · DevSecOps pipeline</span>
              <h2 className="ss-h2">
                Every push runs this pipeline
              </h2>
              <p className="ss-muted" style={{ margin: '10px 0 0' }}>
                A replay of the Jenkins shared-library pipeline every service uses. Click a stage to see what it does, or simulate a
                failed end-to-end test to watch the automatic rollback.
              </p>
            </div>
          </div>
          <PipelineFlow service="frontend" sha={version} />
        </section>

        <section id="topology" className="ss-arch-section">
          <div className="ss-section__head">
            <div>
              <span className="ss-eyebrow">02 · Topology &amp; data flow</span>
              <h2 className="ss-h2">
                How a request moves through the microservices
              </h2>
              <p className="ss-muted" style={{ margin: '10px 0 0' }}>
                Pick a user action to trace it hop by hop. Status dots on each service come from the live health endpoint.
              </p>
            </div>
          </div>
          <ArchitectureExplorer />
        </section>

        <section id="services" className="ss-arch-section">
          <div className="ss-section__head">
            <div>
              <span className="ss-eyebrow">03 · Microservices</span>
              <h2 className="ss-h2">
                Live service health
              </h2>
              <p className="ss-muted" style={{ margin: '10px 0 0' }}>
                Each service is built, versioned, scaled and rolled back on its own. Drain a node during the chaos demo and watch
                this board stay green.
              </p>
            </div>
          </div>
          <HealthBoard />
        </section>

        <section id="kubernetes" className="ss-arch-section">
          <div className="ss-section__head">
            <div>
              <span className="ss-eyebrow">04 · Kubernetes</span>
              <h2 className="ss-h2">
                Built to survive failure
              </h2>
            </div>
          </div>
          <div className="ss-k8s">
            {K8S.map((k) => (
              <article key={k.title} className="ss-card ss-card--hover">
                <span className="ss-icon-tile">
                  <Icon name={k.icon} size={20} />
                </span>
                <h3 className="ss-h3">{k.title}</h3>
                <p>{k.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="iac" className="ss-arch-section">
          <div className="ss-section__head">
            <div>
              <span className="ss-eyebrow">05 · Infrastructure as code</span>
              <h2 className="ss-h2">
                One command from an empty AWS account
              </h2>
              <p className="ss-muted" style={{ margin: '10px 0 0' }}>
                <span className="ss-kbd">./bootstrap.sh</span> provisions and configures everything. Nothing on the platform is set
                up by hand.
              </p>
            </div>
          </div>
          <div className="ss-card ss-iac">
            {IAC.map((s, i) => (
              <div key={s.tool} className="ss-iac__step">
                <span className="ss-iac__num">STEP {String(i + 1).padStart(2, '0')}</span>
                <span className="ss-row" style={{ gap: 10 }}>
                  <span className="ss-icon-tile ss-icon-tile--navy" style={{ width: 38, height: 38 }}>
                    <Icon name={s.icon} size={18} />
                  </span>
                  <h3 className="ss-h3">{s.tool}</h3>
                </span>
                <p>{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="tooling" className="ss-arch-section">
          <div className="ss-section__head">
            <div>
              <span className="ss-eyebrow">06 · DevSecOps tooling</span>
              <h2 className="ss-h2">
                Open the real tools
              </h2>
            </div>
          </div>
          {tooling ? (
            <div className="ss-tools">
              {tools.map((t) => (
                <a
                  key={t.name}
                  className={`ss-tool ss-tool--${t.brand}`}
                  href={`${tooling}${t.path}`}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="tool-link"
                >
                  <span className="ss-tool__head">
                    <span className="ss-tool__logo">
                      <Icon name={t.icon} size={20} />
                    </span>
                    <span className="ss-tool__go" aria-hidden>
                      <Icon name="external" size={15} />
                    </span>
                  </span>
                  <strong className="ss-tool__name">{t.name}</strong>
                  <span className="ss-tool__desc">{t.desc}</span>
                  <span className="ss-tool__path">{t.path}</span>
                </a>
              ))}
              {adminUrl && (
                <a className="ss-tool ss-tool--admin" href={`${adminUrl}/`} target="_blank" rel="noreferrer" data-testid="admin-link">
                  <span className="ss-tool__head">
                    <span className="ss-tool__logo">
                      <Icon name="shield-check" size={20} />
                    </span>
                    <span className="ss-tool__go" aria-hidden>
                      <Icon name="external" size={15} />
                    </span>
                  </span>
                  <strong className="ss-tool__name">Admin console</strong>
                  <span className="ss-tool__desc">Orders, catalogue, customers and e-mail, on its own node and IP</span>
                  <span className="ss-tool__path">{adminUrl.replace(/^https?:\/\//, '')}</span>
                </a>
              )}
            </div>
          ) : (
            <p className="ss-muted">Tooling links appear once the platform is deployed.</p>
          )}
        </section>
      </div>
    </div>
  );
}
