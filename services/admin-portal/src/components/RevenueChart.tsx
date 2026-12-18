'use client';

import { useState } from 'react';
import { money } from '@/lib/format';

/** 14-day revenue bars (pure SVG, no chart library). */
export function RevenueChart({ series }: { series: { date: string; revenueCents: number; orders: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 220;
  const pad = { l: 8, r: 8, t: 16, b: 26 };
  const max = Math.max(1, ...series.map((s) => s.revenueCents));
  const bw = (W - pad.l - pad.r) / Math.max(1, series.length);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const active = hover ?? series.length - 1;
  const point = series[active];
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 6 }}>
        <strong style={{ fontFamily: 'var(--display)', fontSize: 20 }}>{point ? money(point.revenueCents) : '$0.00'}</strong>
        <span className="muted" style={{ fontSize: 13 }}>
          {point ? `${new Date(`${point.date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} · ${point.orders} order${point.orders === 1 ? '' : 's'}` : ''}
        </span>
      </div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Revenue per day, last 14 days">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} className="chart__grid" x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} />
        ))}
        {series.map((s, i) => {
          const h = Math.max(2, H - pad.b - y(s.revenueCents));
          return (
            <g key={s.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.l + i * bw} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
              <rect
                className={`chart__bar${i === active ? ' is-today' : ''}`}
                x={pad.l + i * bw + bw * 0.18}
                y={H - pad.b - h}
                width={bw * 0.64}
                height={h}
                rx={4}
              />
              {i % 2 === series.length % 2 && (
                <text className="chart__axis" x={pad.l + i * bw + bw / 2} y={H - 8} textAnchor="middle">
                  {s.date.slice(5).replace('-', '/')}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
