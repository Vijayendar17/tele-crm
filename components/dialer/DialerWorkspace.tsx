'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Phone,
  Search,
  ArrowLeft,
  ArrowRight,
  Mail,
  BadgeCheck,
  Clock,
  Save,
  PhoneCall,
  Timer,
  Activity,
  Users,
  CalendarClock,
  Ban,
  ListChecks,
  SkipForward,
  CheckCircle2,
  RotateCcw,
  Play,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  APP_TIMEZONE,
  CALL_DISPOSITIONS,
  CANDIDATE_STATUSES,
  STATUS_PRIORITY,
  type CandidateStatus,
} from '@/lib/constants';
import type { Candidate, SafeCallLog } from '@/lib/types';
import { formatUSPhone } from '@/lib/phone';
import { cn, formatDateTime, formatDuration, formatTalkTime, relativeTime, initials } from '@/lib/utils';
import { Card, EmptyState } from '@/components/ui/Card';
import { Badge, CallStatusBadge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { AudioPlayer } from '@/components/admin/AudioPlayer';
import { KpiCard } from '@/components/admin/overview/KpiCard';
import { useSoftphone, type CallEndedEvent } from './SoftphoneProvider';
import { ConnectionPill } from './Softphone';

export type SalesViewMode = 'queue' | 'leads';
type QueueScope = 'priority' | 'new_only' | 'follow_ups';

function toLocalInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isDueFollowUp(c: Candidate): boolean {
  if (!c.follow_up_at || c.do_not_call) return false;
  return new Date(c.follow_up_at).getTime() <= Date.now();
}

/** Schema-resilient candidate update (falls back cleanly if follow_up_at / do_not_call are not migrated yet). */
async function safeUpdateCandidate(
  supabase: SupabaseClient,
  id: string,
  patch: Partial<Pick<Candidate, 'status' | 'notes' | 'follow_up_at' | 'do_not_call'>>,
): Promise<{ data: Candidate | null; error: { message: string } | null }> {
  let res = await supabase.from('candidates').update(patch).eq('id', id).select('*').single();
  if (res.error?.code === 'PGRST204') {
    const fallbackPatch: Record<string, unknown> = {};
    if (patch.status !== undefined) fallbackPatch.status = patch.status;
    if (patch.notes !== undefined) fallbackPatch.notes = patch.notes;
    if (Object.keys(fallbackPatch).length === 0) {
      const current = await supabase.from('candidates').select('*').eq('id', id).single();
      return { data: (current.data as Candidate | null) ?? null, error: null };
    }
    res = await supabase.from('candidates').update(fallbackPatch).eq('id', id).select('*').single();
  }
  return { data: (res.data as Candidate | null) ?? null, error: res.error };
}

interface Stats {
  calls_today: number;
  connected_today: number;
  talk_seconds_today: number;
}

export function DialerWorkspace({
  repName,
  mode = 'queue',
}: {
  repName: string;
  mode?: SalesViewMode;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const { dial, call, status: phoneStatus, onCallEnded } = useSoftphone();

  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<Stats>({ calls_today: 0, connected_today: 0, talk_seconds_today: 0 });
  const [wrapUp, setWrapUp] = useState<CallEndedEvent | null>(null);

  // One-by-one queue state
  const [queueScope, setQueueScope] = useState<QueueScope>('priority');
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [calledSessionIds, setCalledSessionIds] = useState<string[]>([]);
  const [lockedLeadId, setLockedLeadId] = useState<string | null>(null);

  // My Leads & Follow-ups state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<CandidateStatus | 'all' | 'due'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const loadCandidates = useCallback(async () => {
    // RLS guarantees only candidates assigned to this rep are returned.
    const { data, error } = await supabase
      .from('candidates')
      .select('*')
      .order('created_at', { ascending: true })
      .limit(2000);
    if (error) toast(error.message, 'error');
    setCandidates((data ?? []) as Candidate[]);
    setLoading(false);
  }, [supabase, toast]);

  const loadStats = useCallback(async () => {
    const { data } = await supabase.rpc('get_my_call_stats', { p_tz: APP_TIMEZONE });
    if (data?.[0]) setStats(data[0] as Stats);
  }, [supabase]);

  useEffect(() => {
    loadCandidates();
    loadStats();
  }, [loadCandidates, loadStats]);

  // Keep the currently active/wrapping-up lead pinned in the spotlight until wrap-up completes.
  useEffect(() => {
    if (call && call.phase !== 'ended') {
      setLockedLeadId(call.candidate.id);
    }
  }, [call]);

  // After each call: auto-advance New → Contacted (answered calls only; unanswered
  // leads stay New), open wrap-up modal, refresh stats.
  useEffect(
    () =>
      onCallEnded(async (e) => {
        setLockedLeadId(e.candidateId);
        const c = candidates.find((x) => x.id === e.candidateId);
        if (c && c.status === 'New' && e.answered) {
          await safeUpdateCandidate(supabase, c.id, { status: 'Contacted' });
        }
        if (mode === 'leads') setSelectedId(e.candidateId);
        setWrapUp(e);
        await Promise.all([loadCandidates(), loadStats()]);
      }),
    [onCallEnded, candidates, supabase, loadCandidates, loadStats, mode],
  );

  const counts = useMemo(() => {
    const m: Record<string, number> = { all: candidates.length, due: 0, new_uncalled: 0 };
    candidates.forEach((c) => {
      m[c.status] = (m[c.status] ?? 0) + 1;
      if (isDueFollowUp(c)) m.due += 1;
      if (!c.do_not_call && c.status === 'New') m.new_uncalled += 1;
    });
    return m;
  }, [candidates]);

  // ── Sequential One-by-One Queue (strict Excel row order for New leads) ───
  const skippedSet = useMemo(() => new Set(skippedIds), [skippedIds]);
  const calledSet = useMemo(() => new Set(calledSessionIds), [calledSessionIds]);

  const queue = useMemo(() => {
    return candidates
      .filter((c) => {
        if (c.do_not_call) return false;
        if (c.status === 'Closed' || c.status === 'Not Interested') return false;
        if (skippedSet.has(c.id) || calledSet.has(c.id)) return false;
        if (queueScope === 'new_only') return c.status === 'New';
        if (queueScope === 'follow_ups') return c.status === 'Follow-up' || isDueFollowUp(c);
        return true;
      })
      .sort((a, b) => {
        // 1. Overdue scheduled follow-ups first
        const dueDiff = Number(isDueFollowUp(b)) - Number(isDueFollowUp(a));
        if (dueDiff !== 0) return dueDiff;

        // 2. Freshly uploaded "New" leads next — strictly in Excel upload order (created_at ASC)
        const aFresh = a.status === 'New' && !a.last_called_at ? 0 : 1;
        const bFresh = b.status === 'New' && !b.last_called_at ? 0 : 1;
        if (aFresh !== bFresh) return aFresh - bFresh;
        if (aFresh === 0 && bFresh === 0) {
          return a.created_at.localeCompare(b.created_at);
        }

        // 3. Remaining callable queue by status priority, oldest last-called, then upload order
        return (
          STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] ||
          (a.last_called_at ?? '').localeCompare(b.last_called_at ?? '') ||
          a.created_at.localeCompare(b.created_at)
        );
      });
  }, [candidates, skippedSet, calledSet, queueScope]);

  // While a call or wrap-up is active, keep that candidate visible; otherwise show queue[0].
  const currentQueueLead = useMemo(() => {
    if (lockedLeadId) {
      const pinned = candidates.find((c) => c.id === lockedLeadId);
      if (pinned) return pinned;
    }
    return queue[0] ?? null;
  }, [lockedLeadId, candidates, queue]);

  const nextQueueLead = useMemo(() => {
    if (!currentQueueLead) return null;
    return queue.find((c) => c.id !== currentQueueLead.id) ?? null;
  }, [queue, currentQueueLead]);

  // ── My Leads & Follow-ups filtered list ──────────────────────────────────
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return candidates
      .filter((c) =>
        statusFilter === 'all' ? true : statusFilter === 'due' ? isDueFollowUp(c) : c.status === statusFilter,
      )
      .filter(
        (c) =>
          !q ||
          c.full_name.toLowerCase().includes(q) ||
          (c.email ?? '').toLowerCase().includes(q) ||
          (digits.length >= 3 && c.phone_number.includes(digits)),
      )
      .sort(
        (a, b) =>
          Number(Boolean(a.do_not_call)) - Number(Boolean(b.do_not_call)) ||
          Number(isDueFollowUp(b)) - Number(isDueFollowUp(a)) ||
          STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] ||
          a.created_at.localeCompare(b.created_at),
      );
  }, [candidates, search, statusFilter]);

  const selected = candidates.find((c) => c.id === selectedId) ?? null;
  const inCall = !!call && call.phase !== 'ended';
  const connectRate = stats.calls_today ? Math.round((stats.connected_today / stats.calls_today) * 100) : 0;

  const advanceToNextLead = useCallback((finishedCandidateId: string) => {
    setCalledSessionIds((prev) => (prev.includes(finishedCandidateId) ? prev : [...prev, finishedCandidateId]));
    setLockedLeadId(null);
  }, []);

  const skipCurrentLead = useCallback(() => {
    if (!currentQueueLead || inCall) return;
    setSkippedIds((prev) => (prev.includes(currentQueueLead.id) ? prev : [...prev, currentQueueLead.id]));
    setLockedLeadId(null);
    toast(`Skipped ${currentQueueLead.full_name} — moved to end`, 'info');
  }, [currentQueueLead, inCall, toast]);

  const totalSessionLeads = calledSessionIds.length + queue.length;
  const sessionProgressPct = totalSessionLeads > 0 ? Math.round((calledSessionIds.length / totalSessionLeads) * 100) : 0;

  return (
    <div className="pb-28">
      {/* Header + 2-Option Switcher */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-white">
            {mode === 'queue' ? `Hi, ${repName.split(' ')[0]}` : 'My Leads & Follow-ups'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {mode === 'queue'
              ? 'Step through your assigned leads one by one in queue order.'
              : 'Browse all assigned leads, manage follow-up callbacks, and review notes.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-xl border hairline bg-white/[0.02] p-1">
            <Link
              href="/dialer"
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition',
                mode === 'queue' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-200',
              )}
            >
              <PhoneCall className="h-3.5 w-3.5 text-neon-cyan" />
              Dialer Queue
            </Link>
            <Link
              href="/dialer/leads"
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition',
                mode === 'leads' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-200',
              )}
            >
              <ListChecks className="h-3.5 w-3.5" />
              My Leads
              {counts.due > 0 && (
                <span className="num rounded-full bg-amber-400/15 px-1.5 py-0.2 text-[10px] font-semibold text-amber-300">
                  {counts.due}
                </span>
              )}
            </Link>
          </div>
          <ConnectionPill />
        </div>
      </div>

      {/* KPI Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="My Leads"
          value={candidates.length.toLocaleString()}
          icon={<Users className="h-4 w-4" />}
          description={`${counts.new_uncalled ?? 0} uncalled new · ${counts['Follow-up'] ?? 0} follow-ups`}
        />
        <KpiCard
          label="Calls Today"
          value={stats.calls_today.toLocaleString()}
          icon={<PhoneCall className="h-4 w-4" />}
          description="Outbound calls dialed today"
        />
        <KpiCard
          label="Connect Rate"
          value={`${connectRate}%`}
          icon={<Activity className="h-4 w-4" />}
          description={`${stats.connected_today} conversations today`}
        />
        <KpiCard
          label="Talk Time Today"
          value={formatTalkTime(stats.talk_seconds_today)}
          icon={<Timer className="h-4 w-4" />}
          description="Connected talk duration"
        />
      </div>

      {mode === 'queue' ? (
        /* ── OPTION 1: ONE-BY-ONE SEQUENTIAL CALLING QUEUE ──────────────── */
        <div className="space-y-4">
          {/* Queue Control & Progress Bar */}
          <Card className="p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['priority', `Full Queue (${queue.length})`],
                    ['new_only', `New Uploads (${counts.new_uncalled ?? 0})`],
                    ['follow_ups', `Follow-ups (${(counts['Follow-up'] ?? 0) + (counts.due ?? 0) > 0 ? counts['Follow-up'] ?? 0 : 0})`],
                  ] as [QueueScope, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    disabled={inCall}
                    onClick={() => {
                      setQueueScope(key);
                      setLockedLeadId(null);
                    }}
                    className={cn(
                      'rounded-lg px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50',
                      queueScope === key ? 'bg-white/[0.09] text-white' : 'text-slate-400 hover:text-slate-200',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                <span className="num">
                  Called this session: <strong className="text-slate-100">{calledSessionIds.length}</strong>
                </span>
                { nextQueueLead && (
                  <span className="hidden items-center gap-1.5 rounded-lg border hairline bg-white/[0.02] px-2.5 py-1 text-slate-400 md:inline-flex">
                    Up next: <strong className="font-medium text-slate-200">{nextQueueLead.full_name}</strong>
                  </span>
                )}
                {(skippedIds.length > 0 || calledSessionIds.length > 0) && !inCall && (
                  <button
                    type="button"
                    onClick={() => {
                      setSkippedIds([]);
                      setCalledSessionIds([]);
                      setLockedLeadId(null);
                      toast('Queue reset', 'info');
                    }}
                    className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-neon-cyan"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {skippedIds.length > 0 ? `Reset (${skippedIds.length} skipped)` : 'Restart queue'}
                  </button>
                )}
              </div>
            </div>

            {totalSessionLeads > 0 && (
              <div className="mt-3 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                  <div
                    className="h-full rounded-full bg-neon-cyan transition-[width] duration-300"
                    style={{ width: `${sessionProgressPct}%` }}
                  />
                </div>
                <span className="num text-[11px] text-slate-500">
                  {currentQueueLead
                    ? `Lead ${calledSessionIds.length + 1} of ${totalSessionLeads}`
                    : `${calledSessionIds.length} of ${totalSessionLeads} completed`}
                </span>
              </div>
            )}
          </Card>

          {/* Single-Lead Spotlight */}
          {loading ? (
            <Card className="p-12 text-center text-sm text-slate-500">Loading your calling queue…</Card>
          ) : currentQueueLead ? (
            <CandidateDetail
              key={currentQueueLead.id}
              candidate={currentQueueLead}
              queueMode
              queuePosition={calledSessionIds.length + 1}
              queueRemaining={queue.length}
              hasCalledInSession={calledSessionIds.length > 0}
              onSkip={queue.length > 1 && !inCall ? skipCurrentLead : undefined}
              onNextLead={
                !inCall
                  ? () => {
                      advanceToNextLead(currentQueueLead.id);
                    }
                  : undefined
              }
              onSaved={(updated) => {
                setCandidates((xs) => xs.map((x) => (x.id === updated.id ? updated : x)));
                if (updated.do_not_call || updated.status === 'Closed' || updated.status === 'Not Interested') {
                  if (!inCall) advanceToNextLead(updated.id);
                }
              }}
              onCall={() => dial(currentQueueLead)}
              callDisabled={inCall || phoneStatus !== 'ready' || Boolean(currentQueueLead.do_not_call)}
              isOnCall={inCall && call?.candidate.id === currentQueueLead.id}
            />
          ) : (
            <Card className="p-8">
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6 text-neon-emerald" />}
                title={candidates.length === 0 ? 'No leads assigned yet' : 'You’ve reached the end of this queue!'}
                description={
                  candidates.length === 0
                    ? 'Once your admin uploads an Excel sheet and assigns leads to you, they will appear here one by one.'
                    : skippedIds.length > 0
                      ? `You have ${skippedIds.length} skipped lead${skippedIds.length === 1 ? '' : 's'} waiting if you want to revisit them.`
                      : 'All callable leads in this queue have been worked. Check My Leads for follow-ups or reload fresh leads.'
                }
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    {(skippedIds.length > 0 || calledSessionIds.length > 0) && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setSkippedIds([]);
                          setCalledSessionIds([]);
                          setLockedLeadId(null);
                        }}
                      >
                        <RotateCcw className="h-4 w-4" /> Revisit queue
                      </Button>
                    )}
                    <Link href="/dialer/leads">
                      <Button variant="primary">
                        Open My Leads <ArrowRight className="h-4 w-4" />
                      </Button>
                    </Link>
                  </div>
                }
              />
            </Card>
          )}
        </div>
      ) : (
        /* ── OPTION 2: MY LEADS & FOLLOW-UPS LIST ───────────────────────── */
        <div className="grid gap-6 lg:grid-cols-[minmax(320px,420px)_1fr]">
          <Card className={cn('flex min-h-[520px] flex-col overflow-hidden', selected && 'hidden lg:flex')}>
            <div className="space-y-3 border-b hairline p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, email, or skills…"
                  className="field pl-9"
                />
              </div>
              <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
                {(['all', 'due', ...CANDIDATE_STATUSES] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className={cn(
                      'shrink-0 rounded-lg px-2.5 py-1 text-xs transition',
                      statusFilter === s
                        ? 'bg-white/[0.08] text-white'
                        : s === 'due' && counts.due > 0
                          ? 'text-neon-amber hover:text-amber-300'
                          : 'text-slate-500 hover:text-slate-200',
                    )}
                  >
                    {s === 'all' ? 'All' : s === 'due' ? 'Due' : s}{' '}
                    <span className="num ml-0.5 text-[10px] opacity-60">{counts[s] ?? 0}</span>
                  </button>
                ))}
              </div>
            </div>
            <ul className="flex-1 divide-y divide-white/[0.04] overflow-y-auto lg:max-h-[calc(100vh-360px)]">
              {list.map((c) => (
                <li key={c.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(c.id)}
                    onKeyDown={(e) => e.key === 'Enter' && setSelectedId(c.id)}
                    className={cn(
                      'group flex cursor-pointer items-center gap-3 px-4 py-3 transition',
                      selectedId === c.id ? 'bg-neon-cyan/[0.05]' : 'hover:bg-white/[0.02]',
                    )}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.04] text-xs text-slate-300 ring-1 ring-white/10">
                      {initials(c.full_name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-100">{c.full_name}</p>
                      {c.visa_status && (
                        <p className="truncate text-xs text-slate-500">{c.visa_status}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <div className="flex items-center gap-1">
                        {c.do_not_call && <Badge className="bg-rose-400/10 text-rose-300 ring-rose-400/20">DNC</Badge>}
                        {isDueFollowUp(c) && (
                          <Badge className="bg-amber-400/10 text-amber-300 ring-amber-400/20">Due</Badge>
                        )}
                        <StatusBadge status={c.status} />
                      </div>
                      <span className="text-[10px] text-slate-600">{relativeTime(c.last_called_at)}</span>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(c.id);
                        dial(c);
                      }}
                      disabled={inCall || phoneStatus !== 'ready' || Boolean(c.do_not_call)}
                      title={c.do_not_call ? 'Marked Do Not Call' : `Call ${c.full_name}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neon-emerald/10 text-neon-emerald ring-1 ring-neon-emerald/20 transition hover:bg-neon-emerald hover:text-ink-950 disabled:opacity-30 disabled:hover:bg-neon-emerald/10 disabled:hover:text-neon-emerald"
                      aria-label={`Call ${c.full_name}`}
                    >
                      {c.do_not_call ? <Ban className="h-4 w-4 text-rose-400" /> : <Phone className="h-4 w-4" />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {!loading && list.length === 0 && (
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title={candidates.length ? 'Nothing matches' : 'No leads assigned yet'}
                description={candidates.length ? 'Try another filter.' : 'Your admin will assign candidates to you.'}
              />
            )}
          </Card>

          {selected ? (
            <CandidateDetail
              key={selected.id}
              candidate={selected}
              onBack={() => setSelectedId(null)}
              onSaved={(c) => setCandidates((xs) => xs.map((x) => (x.id === c.id ? c : x)))}
              onCall={() => dial(selected)}
              callDisabled={inCall || phoneStatus !== 'ready' || Boolean(selected.do_not_call)}
              isOnCall={inCall && call?.candidate.id === selected.id}
            />
          ) : (
            <Card className="hidden min-h-[520px] items-center justify-center lg:flex">
              <EmptyState
                icon={<ListChecks className="h-5 w-5" />}
                title="Select a lead"
                description="Pick anyone from your assigned leads or follow-ups to view notes, schedule callbacks, or place a call."
              />
            </Card>
          )}
        </div>
      )}

      {wrapUp && (
        <CallWrapUpModal
          event={wrapUp}
          candidate={candidates.find((c) => c.id === wrapUp.candidateId) ?? null}
          isQueueMode={mode === 'queue'}
          onClose={() => {
            const finishedId = wrapUp.candidateId;
            setWrapUp(null);
            if (mode === 'queue') advanceToNextLead(finishedId);
          }}
          onSaved={async () => {
            const finishedId = wrapUp.candidateId;
            setWrapUp(null);
            if (mode === 'queue') advanceToNextLead(finishedId);
            await Promise.all([loadCandidates(), loadStats()]);
          }}
        />
      )}
    </div>
  );
}

function CandidateDetail({
  candidate,
  onBack,
  onSaved,
  onCall,
  callDisabled,
  isOnCall,
  queueMode = false,
  queuePosition,
  queueRemaining,
  hasCalledInSession = false,
  onSkip,
  onNextLead,
}: {
  candidate: Candidate;
  onBack?: () => void;
  onSaved: (c: Candidate) => void;
  onCall: () => void;
  callDisabled: boolean;
  isOnCall: boolean;
  queueMode?: boolean;
  queuePosition?: number;
  queueRemaining?: number;
  hasCalledInSession?: boolean;
  onSkip?: () => void;
  onNextLead?: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const { onCallEnded } = useSoftphone();
  const [notes, setNotes] = useState(candidate.notes ?? '');
  const [followUp, setFollowUp] = useState(toLocalInputValue(candidate.follow_up_at));
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<SafeCallLog[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    // Sales-safe RPC: no recording paths, only a has_recording flag.
    const { data } = await supabase.rpc('get_my_call_logs', { p_candidate_id: candidate.id, p_limit: 20 });
    setHistory((data ?? []) as SafeCallLog[]);
  }, [supabase, candidate.id]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(
    () => onCallEnded((e) => e.candidateId === candidate.id && setTimeout(loadHistory, 800)),
    [onCallEnded, candidate.id, loadHistory],
  );

  async function update(
    patch: Partial<Pick<Candidate, 'status' | 'notes' | 'follow_up_at' | 'do_not_call'>>,
    msg: string,
  ) {
    setSaving(true);
    const { data, error } = await safeUpdateCandidate(supabase, candidate.id, patch);
    setSaving(false);
    if (error || !data) return toast(error?.message ?? 'Update failed', 'error');
    onSaved(data);
    toast(msg, 'success');
  }

  const dirty = notes !== (candidate.notes ?? '');

  const callButtonLabel = candidate.do_not_call
    ? 'Blocked (DNC)'
    : isOnCall
      ? 'On Call…'
      : queueMode
        ? hasCalledInSession
          ? 'Call Next Lead'
          : 'Call This Lead'
        : 'Call';

  return (
    <Card className="animate-fade-in overflow-hidden">
      <div className="border-b hairline p-5">
        {onBack && !queueMode && (
          <button
            onClick={onBack}
            className="mb-4 flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-200 lg:hidden"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to My Leads
          </button>
        )}

        {queueMode && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 rounded-lg bg-neon-cyan/10 px-2.5 py-1 text-xs font-medium text-neon-cyan ring-1 ring-inset ring-neon-cyan/20">
              Current Lead #{queuePosition ?? 1}
              {typeof queueRemaining === 'number' && (
                <span className="text-slate-400">· {queueRemaining} left in queue</span>
              )}
            </span>
            <StatusBadge status={candidate.status} />
          </div>
        )}

        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/[0.06] text-base font-semibold text-white ring-1 ring-white/10">
              {initials(candidate.full_name)}
            </div>
            <div>
              <h2 className="text-xl font-semibold text-white">{candidate.full_name}</h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={candidate.do_not_call ? 'danger' : 'ghost'}
              disabled={saving || isOnCall}
              onClick={() => {
                if (!candidate.do_not_call && !confirm(`Mark ${candidate.full_name} as Do Not Call?`)) return;
                update(
                  { do_not_call: !candidate.do_not_call },
                  candidate.do_not_call ? 'Removed Do Not Call' : 'Marked Do Not Call',
                );
              }}
            >
              <Ban className="h-3.5 w-3.5" /> {candidate.do_not_call ? 'DNC Active' : 'DNC'}
            </Button>

            {queueMode && onSkip && (
              <Button size="md" variant="secondary" onClick={onSkip} disabled={isOnCall}>
                <SkipForward className="h-4 w-4" /> Skip
              </Button>
            )}

            <Button
              variant="success"
              size="lg"
              onClick={onCall}
              disabled={callDisabled}
              className={cn(queueMode ? 'min-w-[180px]' : 'sm:w-36')}
            >
              <Phone className="h-4 w-4" /> {callButtonLabel}
            </Button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <Mail className="h-3.5 w-3.5 text-slate-600" /> {candidate.email ?? 'No email'}
          </span>
          <span className="flex items-center gap-1.5">
            <BadgeCheck className="h-3.5 w-3.5 text-slate-600" />{' '}
            {candidate.visa_status ? <Badge>{candidate.visa_status}</Badge> : 'Visa unknown'}
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-600" /> Last call {relativeTime(candidate.last_called_at)}
          </span>
        </div>
      </div>

      <div className="grid gap-0 xl:grid-cols-[1fr_320px]">
        <div className="space-y-6 p-5">
          <div>
            <p className="label">Lead status</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CANDIDATE_STATUSES.map((s) => (
                <button
                  key={s}
                  disabled={saving}
                  onClick={() => s !== candidate.status && update({ status: s }, `Marked ${s}`)}
                  className={cn(
                    'rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition',
                    candidate.status === s
                      ? 'border-neon-cyan/40 bg-neon-cyan/[0.08] text-white'
                      : 'hairline bg-white/[0.015] text-slate-400 hover:border-white/15 hover:text-slate-100',
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="label">Follow-up callback</p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <CalendarClock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="datetime-local"
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                  className="field pl-9 [color-scheme:dark]"
                />
              </div>
              <Button
                size="sm"
                disabled={saving}
                onClick={() => {
                  const next = new Date(Date.now() + 60 * 60 * 1000);
                  setFollowUp(toLocalInputValue(next.toISOString()));
                  update({ follow_up_at: next.toISOString(), status: 'Follow-up' }, 'Follow-up set for +1 hour');
                }}
              >
                +1h
              </Button>
              <Button
                size="sm"
                disabled={saving}
                onClick={() => {
                  const next = new Date();
                  next.setDate(next.getDate() + 1);
                  next.setHours(10, 0, 0, 0);
                  setFollowUp(toLocalInputValue(next.toISOString()));
                  update({ follow_up_at: next.toISOString(), status: 'Follow-up' }, 'Follow-up set for tomorrow 10am');
                }}
              >
                Tomorrow 10am
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={saving || !followUp || followUp === toLocalInputValue(candidate.follow_up_at)}
                onClick={() =>
                  update(
                    { follow_up_at: new Date(followUp).toISOString(), status: 'Follow-up' },
                    'Follow-up scheduled',
                  )
                }
              >
                Save
              </Button>
              {candidate.follow_up_at && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    setFollowUp('');
                    update({ follow_up_at: null }, 'Follow-up cleared');
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
          </div>

          <div>
            <p className="label">Notes</p>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && dirty) update({ notes }, 'Notes saved');
              }}
              rows={6}
              maxLength={5000}
              placeholder="Call summary, availability, visa timeline, objections, next steps…"
              className="field resize-y leading-relaxed"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-600">⌘/Ctrl + Enter to save</span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={dirty ? 'primary' : 'secondary'}
                  disabled={!dirty}
                  loading={saving}
                  onClick={() => update({ notes }, 'Notes saved')}
                >
                  <Save className="h-3.5 w-3.5" /> Save notes
                </Button>
                {queueMode && onNextLead && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={saving}
                    onClick={async () => {
                      if (dirty) await update({ notes }, 'Notes saved');
                      onNextLead();
                    }}
                  >
                    Done · Load Next Lead <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="border-t hairline p-5 xl:border-l xl:border-t-0">
          <p className="label">My call history</p>
          {history.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-600">No calls placed to this lead yet</p>
          ) : (
            <ul className="space-y-2">
              {history.map((h) => (
                <li key={h.id} className="rounded-xl border hairline bg-white/[0.015] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-300">{formatDateTime(h.created_at, APP_TIMEZONE)}</p>
                      <p className="num text-[11px] text-slate-500">{formatDuration(h.duration_seconds)}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CallStatusBadge status={h.call_status} />
                      <button
                        onClick={() => setPlayingId(playingId === h.id ? null : h.id)}
                        disabled={!h.has_recording}
                        className={cn(
                          'rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-neon-cyan disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400',
                          playingId === h.id && 'text-neon-cyan',
                        )}
                        aria-label={h.has_recording ? 'Play call recording' : 'No recording for this call'}
                        title={h.has_recording ? 'Listen to recording' : 'No recording for this call'}
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {playingId === h.id && (
                    <div className="mt-2">
                      <AudioPlayer
                        key={h.id}
                        callLogId={h.id}
                        title="Recording"
                        onClose={() => setPlayingId(null)}
                        allowDownload={false}
                      />
                    </div>
                  )}
                  {(h.disposition || h.notes) && (
                    <div className="mt-2 border-t border-white/[0.05] pt-1.5 text-xs">
                      {h.disposition && <span className="font-medium text-neon-cyan">{h.disposition}</span>}
                      {h.notes && <p className="mt-0.5 whitespace-pre-wrap text-slate-400">{h.notes}</p>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}

function CallWrapUpModal({
  event,
  candidate,
  isQueueMode,
  onClose,
  onSaved,
}: {
  event: CallEndedEvent;
  candidate: Candidate | null;
  isQueueMode: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [disposition, setDisposition] = useState<string>(event.answered ? 'Connected' : 'No Answer');
  const [callNotes, setCallNotes] = useState('');
  const [leadStatus, setLeadStatus] = useState<CandidateStatus>(
    // Unanswered calls leave a New lead as New; answered ones default to Contacted.
    candidate?.status === 'New' ? (event.answered ? 'Contacted' : 'New') : (candidate?.status ?? 'Contacted'),
  );
  const [followUp, setFollowUp] = useState(toLocalInputValue(candidate?.follow_up_at ?? null));
  const [dnc, setDnc] = useState(Boolean(candidate?.do_not_call));
  const [saving, setSaving] = useState(false);
  const [mailState, setMailState] = useState<'idle' | 'sending' | 'sent'>('idle');

  async function sendIntro() {
    if (!candidate) return;
    setMailState('sending');
    try {
      const res = await fetch(`/api/leads/${candidate.id}/send-intro`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not send the email');
      setMailState('sent');
      toast(`Company intro sent to ${data.to}`, 'success');
    } catch (err) {
      setMailState('idle');
      toast(err instanceof Error ? err.message : 'Could not send the email', 'error');
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const logRes = await fetch(`/api/call-logs/${event.logId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disposition, notes: callNotes }),
      });
      if (!logRes.ok) throw new Error('Could not save call notes');

      if (candidate) {
        const mergedNotes = callNotes.trim()
          ? [candidate.notes?.trim(), callNotes.trim()].filter(Boolean).join('\n')
          : candidate.notes;
        const { error } = await safeUpdateCandidate(supabase, candidate.id, {
          status: leadStatus,
          ...(mergedNotes !== candidate.notes ? { notes: mergedNotes } : {}),
          follow_up_at: followUp ? new Date(followUp).toISOString() : null,
          do_not_call: dnc,
        });
        if (error) throw new Error(error.message);
      }

      toast(isQueueMode ? 'Saved — next lead is ready to call' : 'Call wrap-up saved', 'success');
      await onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Call wrap-up · ${candidate?.full_name ?? 'Lead'}`}>
      <form onSubmit={save} className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border hairline bg-white/[0.02] px-3 py-2 text-xs text-slate-400">
          <span>
            Outcome: <strong className="text-slate-200">{event.status}</strong>
          </span>
          <span className="num">{formatDuration(event.durationSeconds)}</span>
        </div>

        <div>
          <label className="label">Call disposition</label>
          <div className="grid grid-cols-2 gap-1.5">
            {CALL_DISPOSITIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDisposition(d);
                  if (d === 'Callback Requested') setLeadStatus('Follow-up');
                  else if (d === 'Interested') setLeadStatus('Interested');
                  else if (d === 'Not Interested') setLeadStatus('Not Interested');
                }}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-left text-xs transition',
                  disposition === d
                    ? 'border-neon-cyan/40 bg-neon-cyan/[0.08] text-white'
                    : 'hairline text-slate-400 hover:text-slate-200',
                )}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="label">Call notes</label>
          <textarea
            rows={3}
            maxLength={2000}
            value={callNotes}
            onChange={(e) => setCallNotes(e.target.value)}
            placeholder="What happened on this call?"
            className="field resize-y"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Lead status</label>
            <select
              value={leadStatus}
              onChange={(e) => setLeadStatus(e.target.value as CandidateStatus)}
              className="field"
            >
              {CANDIDATE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Follow-up callback</label>
            <input
              type="datetime-local"
              value={followUp}
              onChange={(e) => setFollowUp(e.target.value)}
              className="field [color-scheme:dark]"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-rose-300">
          <input type="checkbox" checked={dnc} onChange={(e) => setDnc(e.target.checked)} className="accent-rose-400" />
          Mark as Do Not Call (blocks future dialing)
        </label>

        {candidate && (
          <div className="flex items-center justify-between gap-3 rounded-xl border hairline bg-white/[0.02] px-3 py-2">
            <div className="min-w-0 text-xs">
              <p className="text-slate-200">Send company intro email</p>
              <p className="truncate text-slate-500">
                {candidate.email ? `To ${candidate.email}` : 'This lead has no email address'}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={sendIntro}
              loading={mailState === 'sending'}
              disabled={!candidate.email || dnc || mailState === 'sent'}
            >
              <Mail className="h-3.5 w-3.5" /> {mailState === 'sent' ? 'Sent' : 'Send email'}
            </Button>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {isQueueMode ? 'Skip & Next Lead' : 'Close'}
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {isQueueMode ? 'Save & Load Next Lead' : 'Save wrap-up'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
