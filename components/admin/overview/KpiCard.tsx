import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface KpiDelta {
  /** Signed change. Only pass this when a real comparison value exists. */
  value: number;
  unit: '%' | 'pp';
  /** What the change is measured against, e.g. "vs yesterday". */
  versus: string;
}

/** Percent change from `previous` to `current`, or null when no baseline exists. */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

function DeltaBadge({ delta }: { delta: KpiDelta }) {
  const rounded = Math.round(delta.value * 10) / 10;
  const flat = rounded === 0;
  const up = rounded > 0;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="flex items-center gap-1.5 text-xs">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium num',
          flat ? 'bg-white/[0.05] text-slate-400' : up ? 'bg-emerald-400/10 text-emerald-300' : 'bg-rose-400/10 text-rose-300',
        )}
      >
        <Icon className="h-3 w-3" />
        {Math.abs(rounded).toLocaleString(undefined, { maximumFractionDigits: 1 })}
        {delta.unit}
      </span>
      <span className="text-slate-500">{delta.versus}</span>
    </span>
  );
}

export function KpiCard({
  label,
  value,
  icon,
  description,
  delta,
  href,
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  description?: React.ReactNode;
  delta?: KpiDelta | null;
  href?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-medium text-slate-400">{label}</p>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.04] text-slate-400 ring-1 ring-inset ring-white/[0.05] transition-colors duration-150 group-hover:bg-neon-cyan/[0.08] group-hover:text-neon-cyan group-hover:ring-neon-cyan/20">
          {icon}
        </span>
      </div>
      <p className="num mt-3 text-[28px] font-semibold leading-none tracking-tight text-white">{value}</p>
      <div className="mt-3 min-h-[20px] text-xs text-slate-500">{delta ? <DeltaBadge delta={delta} /> : description}</div>
      {delta && description && <p className="mt-1 truncate text-xs text-slate-600">{description}</p>}
    </>
  );

  const cls =
    'group glass flex h-full min-h-[132px] flex-col p-5 outline-none transition-all duration-150 hover:border-white/[0.12] hover:bg-[#10141b] focus-visible:ring-2 focus-visible:ring-neon-cyan/40';

  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
