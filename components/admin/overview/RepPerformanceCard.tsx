import Link from 'next/link';
import { ChevronRight, UserPlus, Users } from 'lucide-react';
import type { RepPerformance } from '@/lib/types';
import { cn, formatTalkTime, initials } from '@/lib/utils';
import { Card, CardHeader, EmptyState } from '@/components/ui/Card';

export type RepRow = RepPerformance & { converted: number };

const COLS = 'md:grid-cols-[minmax(0,2.2fr)_repeat(3,minmax(0,0.9fr))_minmax(0,1fr)_minmax(0,0.9fr)_20px]';

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-[0.08em] text-slate-600 md:hidden">{label}</p>
      <div className="num text-sm text-slate-200 md:text-right">{children}</div>
    </div>
  );
}

/** Per-rep calling performance. Every row links to that rep's detail page. */
export function RepPerformanceCard({ reps, rangeLabel }: { reps: RepRow[]; rangeLabel: string }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Rep performance"
        subtitle={`${rangeLabel} · select a rep for details`}
        action={
          reps.length > 0 ? (
            <Link href="/admin/reps" className="shrink-0 text-xs font-medium text-slate-400 transition-colors hover:text-neon-cyan">
              Manage reps
            </Link>
          ) : undefined
        }
      />
      {reps.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No sales reps yet"
          description="Add your first sales rep to assign leads and start tracking calling performance."
          action={
            <Link
              href="/admin/reps"
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-neon-cyan px-4 text-[13px] font-semibold text-ink-950 transition-colors hover:bg-cyan-300 active:scale-[0.98]"
            >
              <UserPlus className="h-4 w-4" /> Add Sales Rep
            </Link>
          }
        />
      ) : (
        <div>
          <div className={cn('hidden gap-4 border-b hairline px-5 py-2.5 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500 md:grid', COLS)}>
            <span>Rep</span>
            <span className="text-right">Calls</span>
            <span className="text-right">Connected</span>
            <span className="text-right">Rate</span>
            <span className="text-right">Talk time</span>
            <span className="text-right" title="Closed leads assigned to this rep">
              Converted
            </span>
            <span />
          </div>
          <ul className="divide-y divide-white/[0.04]">
            {reps.map((r) => {
              const rate = r.calls ? Math.round((r.connected / r.calls) * 100) : 0;
              return (
                <li key={r.rep_id}>
                  <Link
                    href={`/admin/reps/${r.rep_id}`}
                    className={cn(
                      'group grid grid-cols-2 items-center gap-x-4 gap-y-3 px-5 py-3.5 outline-none transition-colors hover:bg-white/[0.025] focus-visible:bg-white/[0.04] sm:grid-cols-3 md:gap-y-0',
                      COLS,
                    )}
                  >
                    <div className="col-span-full flex min-w-0 items-center gap-3 md:col-span-1">
                      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[11px] font-semibold text-slate-100 ring-1 ring-white/10">
                        {initials(r.full_name ?? r.email)}
                        <span
                          className={cn('absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#0d1016]', r.is_active ? 'bg-neon-emerald' : 'bg-slate-600')}
                          title={r.is_active ? 'Active' : 'Inactive'}
                        />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-100">{r.full_name ?? r.email}</p>
                        <p className="truncate text-xs text-slate-500">
                          {r.leads_assigned.toLocaleString()} {r.leads_assigned === 1 ? 'lead' : 'leads'}
                          {!r.is_active && ' · Inactive'}
                        </p>
                      </div>
                    </div>
                    <Stat label="Calls">{r.calls.toLocaleString()}</Stat>
                    <Stat label="Connected">{r.connected.toLocaleString()}</Stat>
                    <Stat label="Rate">
                      <div className="flex items-center gap-2 md:flex-col md:items-end md:gap-1">
                        <span>{r.calls ? `${rate}%` : '—'}</span>
                        <span className="h-1 w-10 overflow-hidden rounded-full bg-white/[0.06]">
                          <span className="block h-full rounded-full bg-neon-cyan/70" style={{ width: `${rate}%` }} />
                        </span>
                      </div>
                    </Stat>
                    <Stat label="Talk time">{formatTalkTime(r.talk_seconds)}</Stat>
                    <Stat label="Converted">{r.converted.toLocaleString()}</Stat>
                    <ChevronRight className="hidden h-4 w-4 text-slate-600 transition-all group-hover:translate-x-0.5 group-hover:text-slate-300 md:block" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}
