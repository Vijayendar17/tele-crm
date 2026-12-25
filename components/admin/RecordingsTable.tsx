'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Play, Download, AudioLines, Search, Mic, MicOff } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { APP_TIMEZONE, CALL_STATUSES } from '@/lib/constants';
import { formatUSPhone } from '@/lib/phone';
import { cn, formatDateTime, formatDuration, sanitizeSearch } from '@/lib/utils';
import { Card, EmptyState } from '@/components/ui/Card';
import { CallStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { useToast } from '@/components/ui/Toast';
import { AudioPlayer, downloadRecording } from './AudioPlayer';

interface Rep {
  id: string;
  full_name: string | null;
  email: string;
}

interface Row {
  id: string;
  created_at: string;
  duration_seconds: number | null;
  call_status: string;
  disposition: string | null;
  notes: string | null;
  recording_storage_path: string | null;
  candidates: { full_name: string; phone_number: string } | null;
  profiles: { full_name: string | null; email: string } | null;
}

const PAGE_SIZE = 25;

export function RecordingsTable({ reps, initialRep = '' }: { reps: Rep[]; initialRep?: string }) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '', rep: initialRep, status: '', from: '', to: '', onlyRecorded: false });
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [playing, setPlaying] = useState<Row | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(sanitizeSearch(filters.search)), 300);
    return () => clearTimeout(t);
  }, [filters.search]);

  useEffect(() => setPage(0), [debouncedSearch, filters.rep, filters.status, filters.from, filters.to, filters.onlyRecorded]);

  const load = useCallback(async () => {
    setLoading(true);
    const embedCandidate = debouncedSearch ? 'candidates!inner(full_name, phone_number)' : 'candidates(full_name, phone_number)';
    const buildQuery = (extraCols: string) => {
      let q = supabase
        .from('call_logs')
        .select(
          `id, created_at, duration_seconds, call_status, ${extraCols}recording_storage_path, ${embedCandidate}, profiles(full_name, email)`,
          { count: 'exact' },
        )
        .order('created_at', { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (debouncedSearch) q = q.ilike('candidates.full_name', `%${debouncedSearch}%`);
      if (filters.rep) q = q.eq('sales_rep_id', filters.rep);
      if (filters.status) q = q.eq('call_status', filters.status);
      if (filters.from) q = q.gte('created_at', new Date(`${filters.from}T00:00:00`).toISOString());
      if (filters.to) q = q.lte('created_at', new Date(`${filters.to}T23:59:59.999`).toISOString());
      if (filters.onlyRecorded) q = q.not('recording_storage_path', 'is', null);
      return q;
    };

    let { data, count, error } = await buildQuery('disposition, notes, ');
    if (error && /disposition|notes/i.test(error.message)) {
      ({ data, count, error } = await buildQuery(''));
    }
    if (error) toast(error.message, 'error');
    setRows((data ?? []) as unknown as Row[]);
    setTotal(count ?? 0);
    setLoading(false);
  }, [supabase, page, debouncedSearch, filters.rep, filters.status, filters.from, filters.to, filters.onlyRecorded, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, ...patch }));

  return (
    <div className="space-y-4">
      {playing && (
        <div className="sticky top-16 z-30 lg:top-4">
          <AudioPlayer
            key={playing.id}
            callLogId={playing.id}
            title={playing.candidates?.full_name ?? 'Deleted lead'}
            subtitle={`${playing.profiles?.full_name ?? '—'} · ${formatDateTime(playing.created_at, APP_TIMEZONE)}`}
            onClose={() => setPlaying(null)}
          />
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="grid gap-3 border-b hairline p-4 md:grid-cols-2 xl:grid-cols-[1fr_180px_160px_150px_150px_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input className="field pl-9" placeholder="Candidate name…" value={filters.search} onChange={(e) => set({ search: e.target.value })} />
          </div>
          <select className="field" value={filters.rep} onChange={(e) => set({ rep: e.target.value })}>
            <option value="">All reps</option>
            {reps.map((r) => (
              <option key={r.id} value={r.id}>
                {r.full_name ?? r.email}
              </option>
            ))}
          </select>
          <select className="field" value={filters.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">All outcomes</option>
            {CALL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <input type="date" className="field [color-scheme:dark]" value={filters.from} onChange={(e) => set({ from: e.target.value })} aria-label="From date" />
          <input type="date" className="field [color-scheme:dark]" value={filters.to} onChange={(e) => set({ to: e.target.value })} aria-label="To date" />
          <button
            onClick={() => set({ onlyRecorded: !filters.onlyRecorded })}
            className={cn(
              'flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs transition',
              filters.onlyRecorded ? 'border-neon-cyan/40 bg-neon-cyan/[0.06] text-neon-cyan' : 'hairline text-slate-400 hover:text-slate-200',
            )}
          >
            <Mic className="h-3.5 w-3.5" /> Recorded
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead>
              <tr className="border-b hairline">
                <th className="table-head">Date</th>
                <th className="table-head">Candidate</th>
                <th className="table-head">Sales rep</th>
                <th className="table-head text-right">Duration</th>
                <th className="table-head">Status</th>
                <th className="table-head">Notes / Disposition</th>
                <th className="table-head text-right">Recording</th>
              </tr>
            </thead>
            <tbody className={cn('divide-y divide-white/[0.04]', loading && 'opacity-50')}>
              {rows.map((r) => (
                <tr key={r.id} className={cn('hover:bg-white/[0.02]', playing?.id === r.id && 'bg-neon-cyan/[0.04]')}>
                  <td className="table-cell whitespace-nowrap text-xs text-slate-400">{formatDateTime(r.created_at, APP_TIMEZONE)}</td>
                  <td className="table-cell">
                    <p className="text-slate-100">{r.candidates?.full_name ?? <span className="text-slate-500">Deleted lead</span>}</p>
                    <p className="font-mono text-[11px] text-slate-500">{formatUSPhone(r.candidates?.phone_number)}</p>
                  </td>
                  <td className="table-cell text-xs">{r.profiles?.full_name ?? r.profiles?.email ?? '—'}</td>
                  <td className="table-cell text-right font-mono text-xs">{formatDuration(r.duration_seconds)}</td>
                  <td className="table-cell">
                    <CallStatusBadge status={r.call_status} />
                  </td>
                  <td className="table-cell min-w-[240px] max-w-[360px]">
                    {r.disposition && <p className="text-xs font-medium text-neon-cyan">{r.disposition}</p>}
                    {r.notes ? (
                      <p className="whitespace-pre-wrap break-words text-xs text-slate-400">{r.notes}</p>
                    ) : !r.disposition ? (
                      <span className="text-xs text-slate-600">—</span>
                    ) : null}
                  </td>
                  <td className="table-cell">
                    <div className="flex justify-end gap-1">
                      {r.recording_storage_path ? (
                        <>
                          <Button size="sm" variant={playing?.id === r.id ? 'primary' : 'secondary'} onClick={() => setPlaying(r)}>
                            <Play className="h-3.5 w-3.5" /> Play
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Download recording"
                            onClick={() => downloadRecording(r.id).catch((e) => toast(e.message, 'error'))}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : (
                        <span className="flex items-center gap-1.5 text-xs text-slate-600">
                          <MicOff className="h-3.5 w-3.5" /> None
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && rows.length === 0 && (
            <EmptyState icon={<AudioLines className="h-5 w-5" />} title="No calls found" description="Try widening the date range or clearing filters." />
          )}
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
      </Card>
    </div>
  );
}
