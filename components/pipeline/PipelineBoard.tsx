'use client';

import { useMemo, useState } from 'react';
import { Ban, CalendarClock, Mail, Phone, Search, UserRound } from 'lucide-react';
import { APP_TIMEZONE, CANDIDATE_STATUSES } from '@/lib/constants';
import { formatUSPhone } from '@/lib/phone';
import { cn, formatDateTime, initials, relativeTime } from '@/lib/utils';
import type { PipelineLead } from '@/lib/pipeline';

const COLUMN_ACCENT: Record<string, string> = {
  New: 'bg-sky-400',
  Contacted: 'bg-slate-400',
  'Follow-up': 'bg-amber-400',
  Interested: 'bg-emerald-400',
  Closed: 'bg-violet-400',
  'Not Interested': 'bg-rose-400',
};

/** Cards rendered per column before "Show more"; keeps big pipelines fast. */
const STEP = 50;

export interface PipelineRep {
  id: string;
  full_name: string | null;
  email: string;
}

export function PipelineBoard({
  leads,
  reps,
  loadFailed,
}: {
  leads: PipelineLead[];
  /** Admin only: enables the rep filter and shows who owns each lead. */
  reps?: PipelineRep[];
  loadFailed: boolean;
}) {
  const [search, setSearch] = useState('');
  const [rep, setRep] = useState('');
  const [shown, setShown] = useState<Record<string, number>>({});

  const repName = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of reps ?? []) m.set(r.id, r.full_name ?? r.email);
    return m;
  }, [reps]);

  const columns = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const filtered = leads.filter((l) => {
      if (rep === 'unassigned' ? l.assigned_to : rep && l.assigned_to !== rep) return false;
      if (!q) return true;
      return (
        l.full_name.toLowerCase().includes(q) ||
        (l.email ?? '').toLowerCase().includes(q) ||
        (digits.length >= 3 && l.phone_number.replace(/\D/g, '').includes(digits))
      );
    });
    return CANDIDATE_STATUSES.map((status) => ({
      status,
      leads: filtered.filter((l) => l.status === status),
    }));
  }, [leads, search, rep]);

  const total = columns.reduce((n, c) => n + c.leads.length, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            className="field pl-9"
            placeholder={reps ? "Name, email or phone…" : "Name or phone…"}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {reps && (
          <select className="field w-full sm:w-56" value={rep} onChange={(e) => setRep(e.target.value)}>
            <option value="">All reps</option>
            <option value="unassigned">Unassigned</option>
            {reps.map((r) => (
              <option key={r.id} value={r.id}>
                {r.full_name ?? r.email}
              </option>
            ))}
          </select>
        )}
        <p className="text-xs text-slate-500 sm:ml-auto">
          {loadFailed ? 'Could not load all leads. Please refresh.' : `${total.toLocaleString()} ${total === 1 ? 'person' : 'people'}`}
        </p>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-3">
        {columns.map(({ status, leads: col }) => {
          const limit = shown[status] ?? STEP;
          return (
            <section
              key={status}
              className="flex max-h-[calc(100vh-14rem)] w-72 shrink-0 flex-col rounded-2xl border hairline bg-white/[0.015]"
            >
              <header className="flex items-center gap-2 border-b hairline px-3 py-2.5">
                <span className={cn('h-2 w-2 rounded-full', COLUMN_ACCENT[status])} />
                <h2 className="text-sm font-medium text-slate-200">{status}</h2>
                <span className="num ml-auto text-xs text-slate-500">{col.length}</span>
              </header>
              <div className="flex-1 space-y-2 overflow-y-auto p-2">
                {col.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-600">No one here</p>
                ) : (
                  col.slice(0, limit).map((l) => (
                    <article key={l.id} className="rounded-xl border hairline bg-ink-900/60 p-3">
                      <div className="flex items-start gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-[11px] font-semibold text-slate-300">
                          {initials(l.full_name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-slate-100">{l.full_name}</p>
                          <p className="flex items-center gap-1 font-mono text-[11px] text-slate-500">
                            <Phone className="h-3 w-3" /> {formatUSPhone(l.phone_number)}
                          </p>
                        </div>
                        {l.do_not_call && (
                          <span title="Do not call" className="text-rose-400">
                            <Ban className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                      <div className="mt-2 space-y-1 text-[11px] text-slate-500">
                        {l.email && (
                          <p className="flex items-center gap-1 truncate">
                            <Mail className="h-3 w-3 shrink-0" /> <span className="truncate">{l.email}</span>
                          </p>
                        )}
                        {l.follow_up_at && (
                          <p className="flex items-center gap-1 text-amber-300/80">
                            <CalendarClock className="h-3 w-3" /> {formatDateTime(l.follow_up_at, APP_TIMEZONE)}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <span>Last call {relativeTime(l.last_called_at)}</span>
                          {reps && (
                            <span className="flex min-w-0 items-center gap-1 truncate text-slate-400">
                              <UserRound className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {l.assigned_to ? (repName.get(l.assigned_to) ?? 'Unknown rep') : 'Unassigned'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    </article>
                  ))
                )}
                {col.length > limit && (
                  <button
                    onClick={() => setShown((s) => ({ ...s, [status]: limit + STEP }))}
                    className="w-full rounded-lg py-2 text-xs text-slate-400 hover:bg-white/5 hover:text-white"
                  >
                    Show {Math.min(STEP, col.length - limit)} more
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

