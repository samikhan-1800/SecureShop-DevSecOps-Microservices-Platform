'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import pipelineData from '@/data/pipeline.json';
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

/** Mirrors jenkins/shared-library/vars/secureShopPipeline.groovy stage-for-stage (content in src/data/pipeline.json). */
const PHASES = pipelineData as unknown as Phase[];

const STAGES = PHASES.flatMap((p) => p.stages);
const E2E = STAGES.findIndex((s) => s.name === 'Playwright E2E');
const STEP_MS = 1400;

type Status = 'queued' | 'running' | 'done' | 'failed' | 'skipped';
type Link = 'idle' | 'flow' | 'done' | 'bad';

const STATUS_LABEL: Record<Status, string> = {
  queued: 'Queued',
  running: 'Running',
  done: 'Passed',
  failed: 'Failed',
  skipped: 'Skipped',
};

const STATUS_ICON: Partial<Record<Status, IconName>> = { running: 'loader', done: 'check', failed: 'x' };

export function PipelineFlow({ service = 'frontend', sha = 'local' }: { service?: string; sha?: string }) {
  const [mode, setMode] = useState<'pass' | 'fail'>('pass');
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const termRef = useRef<HTMLDivElement | null>(null);

  /** Stage indices that actually execute in this run, in order. */
  const order = useMemo(() => STAGES.map((_, i) => i).filter((i) => mode === 'fail' || !STAGES[i].onFailure), [mode]);
  const finished = cursor >= order.length;

  useEffect(() => {
    if (!playing) return;
    timer.current = setTimeout(
      () => setCursor((c) => (c >= order.length ? 0 : c + 1)),
      cursor >= order.length ? 4500 : STEP_MS,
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

  /** State of the connector after physical stage i: skipped stages are transparent. */
  const linkAfter = (i: number): Link => {
    const prev = order.filter((k) => k <= i).pop();
    const next = order.find((k) => k > i);
    if (prev === undefined || next === undefined) return 'idle';
    const ps = statusOf(prev);
    const ns = statusOf(next);
    const settled = ps === 'done' || ps === 'failed';
    if (settled && ns === 'running') return ps === 'failed' ? 'bad' : 'flow';
    if (settled && (ns === 'done' || ns === 'failed')) return 'done';
    return 'idle';
  };

  const focus = selected ?? order[Math.min(cursor, order.length - 1)];
  const focusStage = STAGES[focus];
  const focusStatus = statusOf(focus);

  const log: Line[] = useMemo(() => {
    const lines: Line[] = [['info', `Started by GitHub push · ${service} @ ${sha.slice(0, 7)} · branch main`]];
    order.slice(0, Math.min(cursor + 1, order.length)).forEach((i, pos) => {
      const s = STAGES[i];
      const src = mode === 'fail' && s.failLogs ? s.failLogs : s.logs;
      lines.push([src[0][0], src[0][1].replaceAll('$SERVICE', service).replaceAll('$GIT_SHA', sha.slice(0, 7))]);
      if (pos < cursor) src.slice(1).forEach((l) => lines.push([l[0], l[1].replaceAll('$SERVICE', service)]));
    });
    if (finished) lines.push(mode === 'fail' ? ['bad', 'Finished: FAILURE (rolled back)'] : ['ok', 'Finished: SUCCESS']);
    return lines.slice(-10);
  }, [cursor, order, mode, service, sha, finished]);

  const done = Math.min(cursor, order.length);
  const progress = done / order.length;
  const restart = (m = mode) => {
    setMode(m);
    setCursor(0);
    setSelected(null);
    setPlaying(true);
  };

  let status = { cls: 'is-running', text: `Running · stage ${cursor + 1} of ${order.length}` };
  if (finished) status = mode === 'fail' ? { cls: 'is-bad', text: 'Failed · rolled back' } : { cls: 'is-ok', text: 'Passed · deployed' };

  return (
    <div className="ss-pipe" data-testid="pipeline">
      <div className="ss-pipe__bar">
        <div className="ss-pipe__crumbs">
          <span className="ss-pipe__logo">
            <Icon name="git" size={16} />
          </span>
          <span>jenkins</span>
          <i>/</i>
          <span>secureshop</span>
          <i>/</i>
          <b>{service}</b>
          <i>/</i>
          <span className="ss-pipe__branch">main</span>
        </div>
        <span className={`ss-pipe__status ${status.cls}`} aria-live="polite">
          {finished ? <Icon name={mode === 'fail' ? 'x' : 'check'} size={13} strokeWidth={2.6} /> : <span className="ss-pipe__pulse" />}
          {status.text}
        </span>
        <span className="ss-spacer" />
        <div className="ss-seg" role="group" aria-label="Run scenario">
          <button type="button" aria-pressed={mode === 'pass'} onClick={() => restart('pass')}>
            <Icon name="check" size={14} /> Green run
          </button>
          <button type="button" aria-pressed={mode === 'fail'} onClick={() => restart('fail')}>
            <Icon name="rollback" size={14} /> Failed E2E
          </button>
        </div>
        <button type="button" className="ss-icon-btn" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
          <Icon name={playing ? 'pause' : 'play'} size={15} />
        </button>
        <button type="button" className="ss-icon-btn" onClick={() => restart()} aria-label="Replay">
          <Icon name="refresh" size={15} />
        </button>
      </div>

      <div className="ss-pipe__meter" aria-hidden>
        <div className="ss-pipe__meter-track">
          <div className={`ss-pipe__meter-fill ${finished && mode === 'fail' ? 'is-bad' : ''}`} style={{ width: `${progress * 100}%` }} />
        </div>
        <span>
          {done}/{order.length} stages
        </span>
      </div>

      <div className="ss-pipe__scroll">
        <div className="ss-pipe__flow">
          {PHASES.map((phase, pi) => {
            const lastOfPhase = STAGES.indexOf(phase.stages[phase.stages.length - 1]);
            return (
              <Fragment key={phase.name}>
                <section className="ss-pipe__phase">
                  <header className="ss-pipe__phase-label">
                    <span className="ss-pipe__phase-num">{pi + 1}</span>
                    {phase.name}
                  </header>
                  <ol className="ss-pipe__stages">
                    {phase.stages.map((s, si) => {
                      const i = STAGES.indexOf(s);
                      const st = statusOf(i);
                      const stateIcon = STATUS_ICON[st];
                      return (
                        <li key={s.name} className="ss-pipe__cell">
                          <button
                            type="button"
                            className={`ss-stage is-${st} ${focus === i ? 'is-focus' : ''}`}
                            onClick={() => {
                              setSelected(i);
                              setPlaying(false);
                            }}
                            aria-label={`${s.name}: ${STATUS_LABEL[st]}`}
                          >
                            <span className="ss-stage__icon">
                              <Icon name={s.icon} size={17} />
                            </span>
                            <span className="ss-stage__text">
                              <strong title={s.name}>{s.short}</strong>
                              <small title={s.tool}>{s.onFailure && st === 'skipped' ? 'on failure only' : s.tool}</small>
                            </span>
                            <span className="ss-stage__state" title={STATUS_LABEL[st]}>
                              {stateIcon && (
                                <Icon name={stateIcon} size={11} strokeWidth={3} className={st === 'running' ? 'ss-spin' : undefined} />
                              )}
                            </span>
                          </button>
                          {si < phase.stages.length - 1 && (
                            <span className={`ss-link ss-link--v is-${linkAfter(i)}`} aria-hidden>
                              <i />
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </section>
                {pi < PHASES.length - 1 && (
                  <span className={`ss-link ss-link--h is-${linkAfter(lastOfPhase)}`} aria-hidden>
                    <i />
                  </span>
                )}
              </Fragment>
            );
          })}
        </div>
      </div>

      <div className="ss-pipe__body">
        <div className="ss-pipe__detail">
          <div className="ss-row" style={{ gap: 8 }}>
            <span className="ss-chip-static">
              <Icon name={focusStage.icon} size={13} /> {focusStage.tool}
            </span>
            <span className={`ss-state-tag is-${focusStatus}`}>{STATUS_LABEL[focusStatus]}</span>
          </div>
          <h3>{focusStage.name}</h3>
          <p>{focusStage.desc}</p>
          <p className="ss-pipe__hint">
            <Icon name="eye" size={14} /> Click any stage to inspect it, or switch to <b>Failed E2E</b> to watch the automatic
            rollback.
          </p>
        </div>
        <div className="ss-term" role="log" aria-label="Pipeline console output" ref={termRef}>
          <div className="ss-term__head">
            <span className="ss-term__dot" />
            <span>Console output</span>
            <span className="ss-spacer" />
            <span className="ss-mono">{sha.slice(0, 7)}</span>
          </div>
          <div className="ss-term__body">
            {log.map(([kind, text], i) => (
              <div key={`${i}-${text}`} className={`t-${kind}`}>
                <span className="ss-term__ln">{String(i + 1).padStart(2, '0')}</span>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
