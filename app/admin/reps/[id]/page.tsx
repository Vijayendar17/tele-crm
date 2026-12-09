import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, PhoneCall, Timer, TrendingUp, Users } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requirePageRole } from '@/lib/auth';
import { APP_TIMEZONE, CANDIDATE_STATUSES } from '@/lib/constants';
import type { DailyCallStat, RepPerformance } from '@/lib/types';
import { formatTalkTime, isUuid } from '@/lib/utils';
import { Card, CardHeader, PageHeader } from '@/components/ui/Card';
import { KpiCard } from '@/components/admin/overview/KpiCard';
import { CallVolumeChart } from '@/components/admin/overview/CallVolumeChart';
import { LastCallRecordingCard, RepRecentCallsCard, type RepCallRow } from '@/components/admin/RepCallsSection';

export const metadata = { title: 'Rep Performance' };

const RANGES = {
  today: { label: 'Today', days: 1 },
  '7d': { label: '7 Days', days: 7 },
  '30d': { label: '30 Days', days: 30 },
  '90d': { label: '90 Days', days: 90 },
} as const;
type RangeKey = keyof typeof RANGES;

const BAR: Record<string, string> = {
  New: 'bg-sky-400',
  Contacted: 'bg-slate-400',
  'Follow-up': 'bg-amber-400',
  Interested: 'bg-emerald-400',
  Closed: 'bg-violet-400',
  'Not Interested': 'bg-rose-400',
};

function dayKeyInTz(iso: string | Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(typeof iso === 'string' ? new Date(iso) : iso);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

async function fetchRepDailyStats(
  supabase: SupabaseClient,
  repId: string,
  numDays: number,
  tz: string,
): Promise<DailyCallStat[]> {
  const rpc = await supabase.rpc('admin_daily_call_stats', {
    p_days: numDays,
    p_tz: tz,
    p_rep_id: repId,
  });
  if (!rpc.error && Array.isArray(rpc.data)) {
    return rpc.data as DailyCallStat[];
  }

  // Fallback when the DB still has the 2-parameter admin_daily_call_stats(p_days, p_tz) signature.
  const buckets = new Map<string, DailyCallStat>();
  const now = Date.now();
  for (let i = numDays - 1; i >= 0; i--) {
    const day = dayKeyInTz(new Date(now - i * 86400 * 1000), tz);
    buckets.set(day, { day, calls: 0, connected: 0, talk_seconds: 0 });
  }

  const since = new Date(now - (numDays + 1) * 86400 * 1000).toISOString();
  const { data } = await supabase
    .from('call_logs')
    .select('created_at, answered_at, duration_seconds')
    .eq('sales_rep_id', repId)
    .gte('created_at', since);

  for (const row of data ?? []) {
    const key = dayKeyInTz(row.created_at, tz);
    const b = buckets.get(key);
    if (!b) continue;
    b.calls += 1;
    if (row.answered_at) {
      b.connected += 1;
      b.talk_seconds += Math.max(0, row.duration_seconds ?? 0);
    }
  }
  return Array.from(buckets.values());
}

async function fetchRepCalls(
  supabase: SupabaseClient,
  repId: string,
  opts: { sinceDate?: string; onlyRecorded?: boolean; limit: number },
): Promise<RepCallRow[]> {
  const baseCols = 'id, call_status, duration_seconds, created_at, recording_storage_path, candidates(full_name, phone_number)';
  const run = (cols: string) => {
    let q = supabase
      .from('call_logs')
      .select(cols)
      .eq('sales_rep_id', repId)
      .order('created_at', { ascending: false })
      .limit(opts.limit);
    if (opts.sinceDate) q = q.gte('created_at', opts.sinceDate);
    if (opts.onlyRecorded) q = q.not('recording_storage_path', 'is', null);
    return q;
  };

  const full = await run(`disposition, notes, ${baseCols}`);
  if (!full.error) return (full.data ?? []) as unknown as RepCallRow[];
  const fallback = await run(baseCols);
  return (fallback.data ?? []) as unknown as RepCallRow[];
}

export default async function RepDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ range?: string }>;
}) {
  const { supabase } = await requirePageRole('admin');
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const sp = await searchParams;
  const rangeKey: RangeKey = sp.range && sp.range in RANGES ? (sp.range as RangeKey) : '30d';
  const range = RANGES[rangeKey];
  const sinceDate =
    rangeKey === 'today'
      ? new Date(new Date().setHours(0, 0, 0, 0)).toISOString()
      : new Date(Date.now() - range.days * 86400 * 1000).toISOString();
  const chartDays = rangeKey === 'today' ? 14 : Math.min(range.days, 90);

  const countFor = (status: string) =>
    supabase
      .from('candidates')
      .select('id', { count: 'exact', head: true })
      .eq('assigned_to', id)
      .eq('status', status)
      .then((r) => r.count ?? 0);

  const [repRes, perfRes, days, statusCounts, lastRecordedList, recentCalls] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email, is_active, created_at').eq('id', id).maybeSingle(),
    supabase.rpc('admin_rep_performance', { p_since: sinceDate }),
    fetchRepDailyStats(supabase, id, chartDays, APP_TIMEZONE),
    Promise.all(CANDIDATE_STATUSES.map((s) => countFor(s))),
    fetchRepCalls(supabase, id, { onlyRecorded: true, limit: 1 }),
    fetchRepCalls(supabase, id, { sinceDate, limit: 20 }),
  ]);

  const rep = repRes.data;
  if (!rep) notFound();

  const perf = ((perfRes.data ?? []) as RepPerformance[]).find((r) => r.rep_id === id) ?? {
    rep_id: id,
    full_name: rep.full_name,
    email: rep.email,
    is_active: rep.is_active,
    leads_assigned: 0,
    calls: 0,
    connected: 0,
    talk_seconds: 0,
  };

  const connectRate = perf.calls ? Math.round((perf.connected / perf.calls) * 100) : 0;
  const totalLeads = statusCounts.reduce((a, b) => a + b, 0);
  const maxStatus = Math.max(1, ...statusCounts);
  const repDisplayName = rep.full_name ?? rep.email;
  const lastRecordedCall = lastRecordedList[0] ?? null;

  return (
    <>
      <div className="mb-4">
        <Link
          href="/admin/reps"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-slate-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Sales Reps
        </Link>
      </div>

      <PageHeader
        title={repDisplayName}
        description={`${rep.email} · ${rep.is_active ? 'Active' : 'Inactive'}`}
        action={
          <div className="flex items-center gap-1 rounded-xl border hairline bg-white/[0.02] p-1">
            {(Object.keys(RANGES) as RangeKey[]).map((k) => (
              <Link
                key={k}
                href={`/admin/reps/${id}?range=${k}`}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  rangeKey === k ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {RANGES[k].label}
              </Link>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Assigned Leads"
          value={perf.leads_assigned.toLocaleString()}
          icon={<Users className="h-4 w-4" />}
          description="Click to view assigned leads →"
          href={`/admin/leads?rep=${id}`}
        />
        <KpiCard
          label={`Calls (${range.label})`}
          value={perf.calls.toLocaleString()}
          icon={<PhoneCall className="h-4 w-4" />}
          description="Outbound calls dialed"
        />
        <KpiCard
          label="Connect Rate"
          value={`${connectRate}%`}
          icon={<TrendingUp className="h-4 w-4" />}
          description={`${perf.connected.toLocaleString()} connected`}
        />
        <KpiCard
          label="Talk Time"
          value={formatTalkTime(perf.talk_seconds)}
          icon={<Timer className="h-4 w-4" />}
          description="Total connected talk time"
        />
      </div>

      <LastCallRecordingCard repId={id} repName={repDisplayName} lastRecordedCall={lastRecordedCall} />

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Daily call volume"
            subtitle={`Dialed vs connected · last ${days.length} ${days.length === 1 ? 'day' : 'days'}`}
          />
          <div className="p-5">
            <CallVolumeChart data={days} />
          </div>
        </Card>

        <Card className="flex flex-col">
          <CardHeader
            title="Lead pipeline"
            subtitle={`${totalLeads.toLocaleString()} assigned ${totalLeads === 1 ? 'lead' : 'leads'} by status`}
            action={
              <Link href={`/admin/leads?rep=${id}`} className="text-xs font-medium text-slate-400 hover:text-neon-cyan">
                Manage →
              </Link>
            }
          />
          <ul className="flex-1 space-y-1 p-3">
            {CANDIDATE_STATUSES.map((s, i) => {
              const n = statusCounts[i] ?? 0;
              const pct = totalLeads ? (n / totalLeads) * 100 : 0;
              return (
                <li key={s}>
                  <Link
                    href={`/admin/leads?rep=${id}&status=${encodeURIComponent(s)}`}
                    className="group block rounded-xl px-2.5 py-2 transition-colors hover:bg-white/[0.03]"
                  >
                    <div className="mb-1.5 flex items-center justify-between text-[13px]">
                      <span className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${n ? BAR[s] : 'bg-white/10'}`} />
                        <span className={n ? 'text-slate-200' : 'text-slate-500'}>{s}</span>
                      </span>
                      <span className="flex items-baseline gap-2">
                        <span className={`num font-medium ${n ? 'text-slate-100' : 'text-slate-600'}`}>
                          {n.toLocaleString()}
                        </span>
                        <span className="num w-10 text-right text-xs text-slate-500">
                          {pct.toFixed(pct > 0 && pct < 10 ? 1 : 0)}%
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                      <div
                        className={`h-full rounded-full opacity-80 ${BAR[s]}`}
                        style={{ width: n ? `${Math.max(2, (n / maxStatus) * 100)}%` : '0%' }}
                      />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <RepRecentCallsCard repId={id} rangeLabel={range.label} calls={recentCalls} />
    </>
  );
}
