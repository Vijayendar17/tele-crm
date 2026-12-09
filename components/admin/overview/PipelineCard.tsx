import Link from 'next/link';
import { Upload, Layers } from 'lucide-react';
import { CANDIDATE_STATUSES } from '@/lib/constants';
import { Card, CardHeader } from '@/components/ui/Card';
import { cn } from '@/lib/utils';

const BAR: Record<string, string> = {
  New: 'bg-sky-400',
  Contacted: 'bg-slate-400',
  'Follow-up': 'bg-amber-400',
  Interested: 'bg-emerald-400',
  Closed: 'bg-violet-400',
  'Not Interested': 'bg-rose-400',
};

/** Leads by status as horizontal bars (count + share of all leads). Each row filters the Leads page. */
export function PipelineCard({ counts }: { counts: number[] }) {
  const total = counts.reduce((s, n) => s + n, 0);
  const max = Math.max(1, ...counts);

  return (
    <Card className="flex flex-col">
      <CardHeader title="Pipeline" subtitle={`${total.toLocaleString()} ${total === 1 ? 'lead' : 'leads'} by status`} />
      <ul className="flex-1 space-y-1 p-3">
        {CANDIDATE_STATUSES.map((s, i) => {
          const n = counts[i] ?? 0;
          const pct = total ? (n / total) * 100 : 0;
          return (
            <li key={s}>
              <Link
                href={`/admin/leads?status=${encodeURIComponent(s)}`}
                className="group block rounded-xl px-2.5 py-2 outline-none transition-colors hover:bg-white/[0.03] focus-visible:ring-2 focus-visible:ring-neon-cyan/40"
              >
                <div className="mb-1.5 flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2">
                    <span className={cn('h-2 w-2 rounded-full', n ? BAR[s] : 'bg-white/10')} />
                    <span className={cn(n ? 'text-slate-200' : 'text-slate-500')}>{s}</span>
                  </span>
                  <span className="flex items-baseline gap-2">
                    <span className={cn('num font-medium', n ? 'text-slate-100' : 'text-slate-600')}>{n.toLocaleString()}</span>
                    <span className="num w-10 text-right text-xs text-slate-500">{pct.toFixed(pct > 0 && pct < 10 ? 1 : 0)}%</span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                  <div
                    className={cn('h-full rounded-full opacity-80 transition-[width] duration-500 ease-out', BAR[s])}
                    style={{ width: n ? `${Math.max(2, (n / max) * 100)}%` : '0%' }}
                  />
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
      {total === 0 && (
        <div className="mx-5 mb-5 flex items-center justify-between gap-3 rounded-xl border border-dashed border-white/[0.08] px-4 py-3 text-xs text-slate-500">
          <span className="flex items-center gap-2">
            <Layers className="h-3.5 w-3.5" /> No leads in the pipeline yet.
          </span>
          <Link href="/admin/upload" className="flex items-center gap-1 font-medium text-neon-cyan hover:underline">
            <Upload className="h-3 w-3" /> Import leads
          </Link>
        </div>
      )}
    </Card>
  );
}
