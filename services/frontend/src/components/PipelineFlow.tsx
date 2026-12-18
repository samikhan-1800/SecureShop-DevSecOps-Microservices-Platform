'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Icon, type IconName } from './Icon';

type Line = [kind: 'cmd' | 'out' | 'ok' | 'bad' | 'info', text: string];

interface Stage {
  name: string;
  /** Label on the stage card (the full name shows in the detail panel). */
  short: string;
  tool: string;
  icon: IconName;
  desc: string;
  logs: Line[];
  failLogs?: Line[];
  /** Runs only when an earlier stage failed. */
  onFailure?: boolean;
}

interface Phase {
  name: string;
  stages: Stage[];
}

/** Mirrors jenkins/shared-library/vars/secureShopPipeline.groovy stage-for-stage. */
const PHASES: Phase[] = [
  {
    name: 'Source',
    stages: [
      {
        name: 'Checkout',
        short: 'Checkout',
        tool: 'git · Jenkins',
        icon: 'git',
        desc: 'A GitHub webhook triggers the multibranch job. Jenkins checks out the commit and skips services whose folder did not change.',
        logs: [
          ['cmd', 'git checkout -f $GIT_COMMIT'],
          ['info', 'service changed since last green build → full pipeline'],
        ],
      },
    ],
  },
  {
    name: 'Quality',
    stages: [
      {
        name: 'Lint & unit tests',
        short: 'Unit tests',
        tool: 'ESLint · tsc · Jest',
        icon: 'flask',
        desc: 'ESLint and the TypeScript compiler check the code, then Jest runs the unit tests with coverage inside a pinned Node container.',
        logs: [
          ['cmd', 'npm run lint && npm run test:ci'],
          ['ok', '✓ Tests: 8 passed · coverage written to coverage/lcov.info'],
        ],
      },
      {
        name: 'SonarQube gate',
        short: 'Sonar gate',
        tool: 'SonarQube',
        icon: 'gauge',
        desc: 'Static analysis for bugs, code smells, security hotspots and coverage. The build stops if the quality gate fails.',
        logs: [
          ['cmd', 'sonar-scanner -Dsonar.projectKey=secureshop-$SERVICE'],
          ['ok', '✓ Quality gate: OK'],
        ],
      },
      {
        name: 'Migration dry-run',
        short: 'DB dry-run',
        tool: 'Prisma · Postgres',
        icon: 'database',
        desc: 'Migrations are applied to a throwaway Postgres container, then checked for drift against schema.prisma before they can touch RDS.',
        logs: [
          ['cmd', 'prisma migrate deploy   # shadow database'],
          ['ok', '✓ no drift between migrations and schema.prisma'],
        ],
      },
    ],
  },
  {
    name: 'Build & secure',
    stages: [
      {
        name: 'Build image',
        short: 'Build',
        tool: 'Docker',
        icon: 'container',
        desc: 'A multi-stage build produces a small image that runs as a non-root user with no package manager, labelled with the git revision.',
        logs: [
          ['cmd', 'docker build --pull -t registry/secureshop/$SERVICE:$GIT_SHA .'],
          ['ok', '✓ image built (node:24-alpine, non-root)'],
        ],
      },
      {
        name: 'Trivy scan',
        short: 'Trivy scan',
        tool: 'Trivy',
        icon: 'scan',
        desc: 'The image is scanned for OS and library vulnerabilities. Any fixable HIGH or CRITICAL CVE fails the build.',
        logs: [
          ['cmd', 'trivy image --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1'],
          ['ok', '✓ Trivy gate passed: 0 HIGH, 0 CRITICAL'],
        ],
      },
      {
        name: 'Push image',
        short: 'Push',
        tool: 'Private registry',
        icon: 'upload',
        desc: 'Only a scanned image is pushed to the private registry on the tooling host, tagged with the immutable commit SHA.',
        logs: [
          ['cmd', 'docker push registry/secureshop/$SERVICE:$GIT_SHA'],
          ['ok', '✓ pushed digest sha256:…'],
        ],
      },
    ],
  },
  {
    name: 'Release',
    stages: [
      {
        name: 'Sync secrets',
        short: 'Secrets',
        tool: 'Secrets Manager',
        icon: 'key',
        desc: 'Runtime secrets (JWT key, DB and Redis credentials) are read from AWS Secrets Manager and written to a Kubernetes Secret. They never appear in the log.',
        logs: [
          ['cmd', 'kubectl create secret generic secureshop-app --dry-run=client | kubectl apply -f -'],
          ['ok', '✓ secret/secureshop-app configured'],
        ],
      },
      {
        name: 'Migrate RDS',
        short: 'Migrate DB',
        tool: 'Prisma → RDS',
        icon: 'database',
        desc: 'Backwards-compatible (expand/contract) migrations run against Amazon RDS from the same image that is about to ship.',
        logs: [
          ['cmd', 'docker run $IMAGE prisma migrate deploy'],
          ['ok', '✓ all migrations applied'],
        ],
      },
      {
        name: 'Rolling deploy',
        short: 'Deploy',
        tool: 'kubectl',
        icon: 'rocket',
        desc: 'A zero-downtime rolling update (maxUnavailable 0, maxSurge 1). New pods only receive traffic once their readiness probe passes.',
        logs: [
          ['cmd', 'kubectl apply -f k8s/ && kubectl rollout status deploy/$SERVICE'],
          ['ok', '✓ deployment "$SERVICE" successfully rolled out'],
        ],
      },
    ],
  },
  {
    name: 'Verify',
    stages: [
      {
        name: 'Playwright E2E',
        short: 'E2E tests',
        tool: 'Playwright',
        icon: 'eye',
        desc: 'A real browser signs up, shops, pays with a test card and checks the order. It also checks the security headers and the cookie flags.',
        logs: [
          ['cmd', 'npx playwright test'],
          ['ok', '✓ 11 passed (storefront, journey, API, architecture)'],
        ],
        failLogs: [
          ['cmd', 'npx playwright test'],
          ['bad', '✘ journey.spec.ts: checkout → expected "Paid"'],
        ],
      },
      {
        name: 'Auto-rollback',
        short: 'Rollback',
        tool: 'kubectl rollout undo',
        icon: 'rollback',
        onFailure: true,
        desc: 'Runs only when E2E fails: the Deployment is rolled back to the revision captured before the deploy, so users never stay on a broken release.',
        logs: [
          ['cmd', 'kubectl rollout undo deploy/$SERVICE --to-revision=$BEFORE'],
          ['ok', '✓ rolled back: previous version serving traffic'],
        ],
      },
      {
        name: 'Notify',
        short: 'Notify',
        tool: 'Slack · Grafana',
        icon: 'bell',
        desc: 'The result goes to Slack with links to the build log, the Grafana dashboard and the storefront.',
        logs: [['info', '→ Slack: ✅ secureshop/$SERVICE/main SUCCESS']],
        failLogs: [['info', '→ Slack: ❌ FAILURE · rolled back automatically']],
      },
    ],
  },
];

const STAGES = PHASES.flatMap((p) => p.stages);
const E2E = STAGES.findIndex((s) => s.name === 'Playwright E2E');
const STEP_MS = 1300;

type Status = 'queued' | 'running' | 'done' | 'failed' | 'skipped';

export function PipelineFlow({ service = 'frontend', sha = 'local' }: { service?: string; sha?: string }) {
  const [mode, setMode] = useState<'pass' | 'fail'>('pass');
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Stage indices that actually execute in this run, in order. */
  const order = useMemo(() => STAGES.map((_, i) => i).filter((i) => mode === 'fail' || !STAGES[i].onFailure), [mode]);
  const finished = cursor >= order.length;

  useEffect(() => {
    if (!playing) return;
    timer.current = setTimeout(
      () => setCursor((c) => (c >= order.length ? 0 : c + 1)),
      cursor >= order.length ? 4200 : STEP_MS,
    );
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [cursor, playing, order.length]);

  const statusOf = (i: number): Status => {
    const pos = order.indexOf(i);
    if (pos === -1) return 'skipped';
    if (pos < cursor) return mode === 'fail' && i === E2E ? 'failed' : 'done';
    if (pos === cursor) return 'running';
    return 'queued';
  };

  const focus = selected ?? order[Math.min(cursor, order.length - 1)];
  const focusStage = STAGES[focus];

  const log: Line[] = useMemo(() => {
    const lines: Line[] = [['info', `Started by GitHub push · ${service} @ ${sha.slice(0, 7)} · branch main`]];
    order.slice(0, Math.min(cursor + 1, order.length)).forEach((i, pos) => {
      const s = STAGES[i];
      const src = mode === 'fail' && s.failLogs ? s.failLogs : s.logs;
      lines.push([src[0][0], src[0][1].replaceAll('$SERVICE', service).replaceAll('$GIT_SHA', sha.slice(0, 7))]);
      if (pos < cursor) src.slice(1).forEach((l) => lines.push([l[0], l[1].replaceAll('$SERVICE', service)]));
    });
    if (finished) lines.push(mode === 'fail' ? ['bad', 'Finished: FAILURE (rolled back)'] : ['ok', 'Finished: SUCCESS']);
    return lines.slice(-9);
  }, [cursor, order, mode, service, sha, finished]);

  const progress = Math.min(cursor / order.length, 1);
  const restart = (m = mode) => {
    setMode(m);
    setCursor(0);
    setSelected(null);
    setPlaying(true);
  };

  const status = finished
    ? mode === 'fail'
      ? { cls: 'ss-pipe__status--bad', text: 'Failed, rolled back' }
      : { cls: 'ss-pipe__status--ok', text: 'Passed, deployed' }
    : { cls: '', text: `Running · stage ${cursor + 1}/${order.length}` };

  return (
    <div className="ss-pipe" data-testid="pipeline">
      <div className="ss-pipe__bar">
        <span className="ss-pipe__lights" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <span className="ss-pipe__title">jenkins › secureshop › {service} › main</span>
        <span className={`ss-pipe__status ${status.cls}`} aria-live="polite">
          {!finished && <Icon name="loader" size={13} className="ss-spin" />}
          {status.text}
        </span>
        <span className="ss-spacer" />
        <div className="ss-row" style={{ gap: 6 }}>
          <button className="ss-btn ss-btn--dark ss-btn--sm" onClick={() => setPlaying((p) => !p)}>
            <Icon name={playing ? 'pause' : 'play'} size={14} /> {playing ? 'Pause' : 'Play'}
          </button>
          <button className="ss-btn ss-btn--dark ss-btn--sm" onClick={() => restart()}>
            <Icon name="refresh" size={14} /> Replay
          </button>
        </div>
      </div>

      <div className="ss-pipe__track">
        <div className="ss-pipe__phases">
          {PHASES.map((phase) => (
            <div
              key={phase.name}
              className="ss-pipe__phase"
              style={{ gridColumn: `span ${phase.stages.length}`, '--n': phase.stages.length } as CSSProperties}
            >
              <span>{phase.name}</span>
              <div className="ss-pipe__stages">
                {phase.stages.map((s) => {
                  const i = STAGES.indexOf(s);
                  const st = statusOf(i);
                  return (
                    <button
                      key={s.name}
                      type="button"
                      className={`ss-stage is-${st} ${selected === i ? 'is-selected' : ''}`}
                      onClick={() => {
                        setSelected(i);
                        setPlaying(false);
                      }}
                      aria-label={`${s.name}: ${st}`}
                    >
                      <span className="ss-stage__icon">
                        <Icon
                          name={st === 'running' ? 'loader' : st === 'done' ? 'check' : st === 'failed' ? 'x' : s.icon}
                          size={16}
                          strokeWidth={2.2}
                        />
                      </span>
                      <strong>{s.short}</strong>
                      <small>{s.onFailure && st === 'skipped' ? 'on failure' : s.tool}</small>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="ss-pipe__progress" aria-hidden>
          <div style={{ width: `${progress * 100}%` }} />
          <i style={{ left: `${progress * 100}%` }} />
        </div>
      </div>

      <div className="ss-pipe__body">
        <div className="ss-pipe__detail">
          <span className="ss-pipe__tool">
            <Icon name={focusStage.icon} size={13} /> {focusStage.tool}
          </span>
          <h3>{focusStage.name}</h3>
          <p>{focusStage.desc}</p>
          <div className="ss-pipe__controls">
            <button className={`ss-btn ss-btn--sm ${mode === 'pass' ? 'ss-btn--primary' : 'ss-btn--dark'}`} onClick={() => restart('pass')}>
              <Icon name="check" size={14} /> Green run
            </button>
            <button className={`ss-btn ss-btn--sm ${mode === 'fail' ? 'ss-btn--primary' : 'ss-btn--dark'}`} onClick={() => restart('fail')}>
              <Icon name="rollback" size={14} /> Simulate failed E2E
            </button>
          </div>
        </div>
        <div className="ss-term" role="log" aria-label="Pipeline console output">
          {log.map(([kind, text], i) => (
            <div key={`${i}-${text}`} className={`t-${kind}`}>
              {text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
