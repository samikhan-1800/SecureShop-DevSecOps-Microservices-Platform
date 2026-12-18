'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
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
          <button type="button" className="ss-btn ss-btn--dark ss-btn--sm" onClick={() => setPlaying((p) => !p)}>
            <Icon name={playing ? 'pause' : 'play'} size={14} /> {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="ss-btn ss-btn--dark ss-btn--sm" onClick={() => restart()}>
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
            <button type="button" className={`ss-btn ss-btn--sm ${mode === 'pass' ? 'ss-btn--primary' : 'ss-btn--dark'}`} onClick={() => restart('pass')}>
              <Icon name="check" size={14} /> Green run
            </button>
            <button type="button" className={`ss-btn ss-btn--sm ${mode === 'fail' ? 'ss-btn--primary' : 'ss-btn--dark'}`} onClick={() => restart('fail')}>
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
