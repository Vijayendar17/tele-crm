import {
  Users,
  Inbox,
  PhoneCall,
  TrendingUp,
  Timer,
  UserCheck,
} from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { APP_TIMEZONE, CANDIDATE_STATUSES } from '@/lib/constants';
import type { DailyCallStat, RepPerformance } from '@/lib/types';
import { formatTalkTime } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/Card';
import { KpiCard, percentChange, type KpiDelta } from './KpiCard';
import { CallVolumeChart } from './CallVolumeChart';
import { PipelineCard } from './PipelineCard';
import { RepPerformanceCard, type RepRow } from './RepPerformanceCard';
import { RecentCalls, type RecentCall } from './RecentCalls';

export const RANGES = {
  today: { label: 'Today', days: 1 },
  '7d': { label: '7 Days', days: 7 },
  '30d': { label: '30 Days', days: 30 },
  '90d': { label: '90 Days', days: 90 },
} as const;
export type RangeKey = keyof typeof RANGES;

const RANGE_PHRASE: Record<RangeKey, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
};

/**
 * Latest calls. Newer schema versions add `disposition` / `notes`; if the database has not been
 * migrated yet we fall back to the base columns so the dashboard never silently renders empty.
 */
async function recentCalls(supabase: SupabaseClient) {
  const base = 'id, call_status, duration_seconds, created_at, hangup_cause, recording_storage_path';
  const embeds = 'candidates(full_name, phone_number), profiles(full_name, email)';
  const full = await supabase
    .from('call_logs')
    .select(`${base}, disposition, notes, ${embeds}`)
    .order('created_at', { ascending: false })
    .limit(8);
  if (!full.error) return full;
  return supabase.from('call_logs').select(`${base}, ${embeds}`).order('created_at', { ascending: false }).limit(8);
}

/** Server component: runs every dashboard query (real data only) and lays out the sections. */
export async function OverviewData({ supabase, rangeKey }: { supabase: SupabaseClient; rangeKey: RangeKey }) {
  const range = RANGES[rangeKey];

  const countFor = (build: (q: any) => any) =>
    build(supabase.from('candidates').select('id', { count: 'exact', head: true })).then(
      (r: { count: number | null }) => r.count ?? 0,
    );

  const sinceDate =
    rangeKey === 'today'
      ? new Date(new Date().setHours(0, 0, 0, 0)).toISOString()
      : new Date(Date.now() - range.days * 86400 * 1000).toISOString();

  // Chart window: the selected range (min. 14 days when "Today" so there is context and a yesterday baseline).
  const chartDays = rangeKey === 'today' ? 14 : range.days;

  const [total, unassigned, addedInRange, statusCounts, daily, reps, recent] = await Promise.all([
    countFor((q) => q),
    countFor((q) => q.is('assigned_to', null)),
    countFor((q) => q.gte('created_at', sinceDate)),
    Promise.all(CANDIDATE_STATUSES.map((s) => countFor((q) => q.eq('status', s)))),
    supabase.rpc('admin_daily_call_stats', { p_days: chartDays, p_tz: APP_TIMEZONE }),
    supabase.rpc('admin_rep_performance', { p_since: sinceDate }),
    recentCalls(supabase),
  ]);

  const days = (daily.data ?? []) as DailyCallStat[];
  const empty: DailyCallStat = { day: '', calls: 0, connected: 0, talk_seconds: 0 };
  const today = days[days.length - 1] ?? empty;
  const yesterday = days.length > 1 ? days[days.length - 2]! : null;

  const repList = (reps.data ?? []) as RepPerformance[];
  const activeReps = repList.filter((r) => r.is_active).length;

  // Converted = leads currently in "Closed" status assigned to each rep.
  const closedCounts = await Promise.all(
    repList.map((r) => countFor((q) => q.eq('status', 'Closed').eq('assigned_to', r.rep_id))),
  );
  const repRows: RepRow[] = repList.map((r, i) => ({ ...r, converted: closedCounts[i] ?? 0 }));

  // ── KPI deltas: only when a real baseline (yesterday) exists ────────────────
  const todayRate = today.calls ? (today.connected / today.calls) * 100 : 0;
  const callsChange = yesterday ? percentChange(today.calls, yesterday.calls) : null;
  const talkChange = yesterday ? percentChange(today.talk_seconds, yesterday.talk_seconds) : null;
  const rateDelta: KpiDelta | null =
    yesterday && yesterday.calls > 0 && today.calls > 0
      ? { value: todayRate - (yesterday.connected / yesterday.calls) * 100, unit: 'pp', versus: 'vs yesterday' }
      : null;
  const callsDelta: KpiDelta | null = callsChange === null ? null : { value: callsChange, unit: '%', versus: 'vs yesterday' };
  const talkDelta: KpiDelta | null = talkChange === null ? null : { value: talkChange, unit: '%', versus: 'vs yesterday' };

  return (
    <div className="space-y-6">
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <KpiCard
          label="Total Leads"
          value={total.toLocaleString()}
          icon={<Users className="h-4 w-4" />}
          description={`${addedInRange.toLocaleString()} added · ${RANGE_PHRASE[rangeKey].toLowerCase()}`}
          href="/admin/leads"
        />
        <KpiCard
          label="Unassigned Leads"
          value={unassigned.toLocaleString()}
          icon={<Inbox className="h-4 w-4" />}
          description={unassigned ? 'Waiting for a rep · assign now' : 'All leads are assigned'}
          href="/admin/leads?rep=unassigned"
        />
        <KpiCard
          label="Calls Today"
          value={today.calls.toLocaleString()}
          icon={<PhoneCall className="h-4 w-4" />}
          delta={callsDelta}
          description={callsDelta ? undefined : yesterday && yesterday.calls === 0 ? 'No calls yesterday to compare' : 'Dialed since midnight'}
          href="/admin/recordings"
        />
        <KpiCard
          label="Connect Rate"
          value={`${today.calls ? Math.round(todayRate) : 0}%`}
          icon={<TrendingUp className="h-4 w-4" />}
          delta={rateDelta}
          description={`${today.connected.toLocaleString()} of ${today.calls.toLocaleString()} connected today`}
        />
        <KpiCard
          label="Talk Time Today"
          value={formatTalkTime(today.talk_seconds)}
          icon={<Timer className="h-4 w-4" />}
          delta={talkDelta}
          description={talkDelta ? undefined : yesterday && yesterday.talk_seconds === 0 ? 'No talk time yesterday to compare' : 'Connected call time'}
        />
        <KpiCard
          label="Active Reps"
          value={activeReps.toLocaleString()}
          icon={<UserCheck className="h-4 w-4" />}
          description={`of ${repList.length.toLocaleString()} ${repList.length === 1 ? 'rep' : 'reps'} total`}
          href="/admin/reps"
        />
      </section>

      <section aria-label="Analytics" className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Call volume"
            subtitle={`Dialed vs connected · last ${days.length} ${days.length === 1 ? 'day' : 'days'}`}
          />
          <div className="p-5">
            <CallVolumeChart data={days} />
          </div>
        </Card>
        <PipelineCard counts={statusCounts} />
      </section>

      <section aria-label="Team activity" className="grid gap-6 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <RepPerformanceCard reps={repRows} rangeLabel={RANGE_PHRASE[rangeKey]} />
        </div>
        <div className="xl:col-span-2">
          <RecentCalls calls={(recent.data ?? []) as unknown as RecentCall[]} />
        </div>
      </section>
    </div>
  );
}
