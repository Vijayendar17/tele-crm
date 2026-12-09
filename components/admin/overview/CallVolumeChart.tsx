'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { PhoneCall } from 'lucide-react';
import type { DailyCallStat } from '@/lib/types';
import { EmptyState } from '@/components/ui/Card';

const HEIGHT_DESKTOP = 264;
const HEIGHT_MOBILE = 220;
const PAD = { top: 16, right: 12, bottom: 28, left: 36 };

function niceStep(max: number, ticks = 4): number {
  const rough = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * pow >= rough) return Math.max(1, m * pow);
  }
  return pow * 10;
}

const fmtDay = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });

/**
 * Dependency-free responsive SVG line chart: dialed vs connected calls per day,
 * with a hover/touch crosshair, tooltip, axis labels and legend.
 */
export function CallVolumeChart({ data }: { data: DailyCallStat[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.floor(entry!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const totals = useMemo(() => {
    const dialed = data.reduce((s, d) => s + d.calls, 0);
    const connected = data.reduce((s, d) => s + d.connected, 0);
    return { dialed, connected, rate: dialed ? Math.round((connected / dialed) * 100) : 0 };
  }, [data]);

  const height = width < 480 ? HEIGHT_MOBILE : HEIGHT_DESKTOP;
  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;

  const maxVal = Math.max(1, ...data.map((d) => d.calls));
  const step = niceStep(maxVal);
  const yMax = Math.max(step, Math.ceil(maxVal / step) * step);
  const yTicks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);

  const x = (i: number) => PAD.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / yMax) * innerH;

  const line = (key: 'calls' | 'connected') => data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
  const area = (key: 'calls' | 'connected') =>
    data.length > 1 ? `${line(key)} L${x(data.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z` : '';

  // Choose evenly spaced x labels that fit.
  const maxLabels = Math.max(2, Math.floor(innerW / 64));
  const labelEvery = Math.max(1, Math.ceil(data.length / maxLabels));
  const labelFmt: Intl.DateTimeFormatOptions = data.length > 31 ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' };

  const onMove = (clientX: number, rect: DOMRect) => {
    if (!data.length) return;
    const rel = clientX - rect.left - PAD.left;
    const idx = Math.round((rel / innerW) * (data.length - 1));
    setHover(Math.min(data.length - 1, Math.max(0, idx)));
  };

  const hasData = totals.dialed > 0;
  const active = hover !== null ? data[hover] : null;
  const tipLeft = hover !== null ? x(hover) : 0;
  const flipTip = tipLeft > width * 0.6;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <dl className="flex items-center gap-6">
          <div>
            <dt className="text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">Dialed</dt>
            <dd className="num text-lg font-semibold text-white">{totals.dialed.toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">Connected</dt>
            <dd className="num text-lg font-semibold text-white">{totals.connected.toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">Connect rate</dt>
            <dd className="num text-lg font-semibold text-white">{totals.rate}%</dd>
          </div>
        </dl>
        <div className="flex items-center gap-4 text-xs text-slate-400" aria-label="Legend">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 rounded-full bg-slate-400" /> Dialed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 rounded-full bg-neon-cyan" /> Connected
          </span>
        </div>
      </div>

      <div ref={wrapRef} className="relative w-full" style={{ height }}>
        {!hasData ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-white/[0.08]">
            <EmptyState
              icon={<PhoneCall className="h-5 w-5" />}
              title="No calls in this period"
              description="Dialed and connected calls will be charted here as your reps start calling."
            />
          </div>
        ) : (
          <>
            <svg
              width={width}
              height={height}
              role="img"
              aria-label={`Dialed versus connected calls over the last ${data.length} days`}
              className="touch-pan-y select-none overflow-visible"
              onPointerMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
              onPointerDown={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
              onPointerLeave={() => setHover(null)}
            >
              <defs>
                <linearGradient id="vol-connected" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="vol-dialed" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#94a3b8" stopOpacity="0.12" />
                  <stop offset="100%" stopColor="#94a3b8" stopOpacity="0" />
                </linearGradient>
              </defs>

              {yTicks.map((t) => (
                <g key={t}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="rgba(255,255,255,0.05)" strokeDasharray={t === 0 ? undefined : '3 4'} />
                  <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-slate-600 text-[10px]" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {t}
                  </text>
                </g>
              ))}

              {data.map((d, i) =>
                i % labelEvery === (data.length - 1) % labelEvery ? (
                  <text key={d.day} x={x(i)} y={height - 8} textAnchor="middle" className="fill-slate-600 text-[10px]">
                    {fmtDay(d.day, labelFmt)}
                  </text>
                ) : null,
              )}

              <path d={area('calls')} fill="url(#vol-dialed)" />
              <path d={area('connected')} fill="url(#vol-connected)" />
              <path d={line('calls')} fill="none" stroke="#94a3b8" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
              <path d={line('connected')} fill="none" stroke="#22d3ee" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

              {hover !== null && active && (
                <g>
                  <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke="rgba(255,255,255,0.14)" />
                  <circle cx={x(hover)} cy={y(active.calls)} r={4} fill="#0d1016" stroke="#94a3b8" strokeWidth={2} />
                  <circle cx={x(hover)} cy={y(active.connected)} r={4} fill="#0d1016" stroke="#22d3ee" strokeWidth={2} />
                </g>
              )}
            </svg>

            {hover !== null && active && (
              <div
                className="pointer-events-none absolute top-2 z-10 w-40 rounded-xl border border-white/[0.08] bg-[#11151c] p-3 text-xs shadow-popover"
                style={{ left: flipTip ? tipLeft - 12 : tipLeft + 12, transform: flipTip ? 'translateX(-100%)' : undefined }}
              >
                <p className="mb-2 font-medium text-white">{fmtDay(active.day, { weekday: 'short', month: 'short', day: 'numeric' })}</p>
                <p className="flex items-center justify-between text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-slate-400" /> Dialed
                  </span>
                  <span className="num font-medium text-slate-100">{active.calls}</span>
                </p>
                <p className="mt-1 flex items-center justify-between text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-neon-cyan" /> Connected
                  </span>
                  <span className="num font-medium text-slate-100">{active.connected}</span>
                </p>
                <p className="mt-1 flex items-center justify-between text-slate-500">
                  <span>Connect rate</span>
                  <span className="num">{active.calls ? `${Math.round((active.connected / active.calls) * 100)}%` : '—'}</span>
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
