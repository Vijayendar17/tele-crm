'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, AudioLines, Eye, Mic, MicOff, PhoneCall, Play } from 'lucide-react';
import { APP_TIMEZONE } from '@/lib/constants';
import { formatUSPhone } from '@/lib/phone';
import { cn, formatDateTime, formatDuration, relativeTime } from '@/lib/utils';
import { Card, CardHeader, EmptyState } from '@/components/ui/Card';
import { CallStatusBadge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { AudioPlayer } from '@/components/admin/AudioPlayer';

export interface RecentCall {
  id: string;
  call_status: string;
  duration_seconds: number | null;
  created_at: string;
  disposition: string | null;
  notes: string | null;
  hangup_cause: string | null;
  recording_storage_path: string | null;
  candidates: { full_name: string; phone_number: string } | null;
  profiles: { full_name: string | null; email: string } | null;
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm text-slate-200">{children}</dd>
    </div>
  );
}

export function RecentCalls({ calls }: { calls: RecentCall[] }) {
  const [selected, setSelected] = useState<RecentCall | null>(null);
  const [playing, setPlaying] = useState(false);

  const close = () => {
    setSelected(null);
    setPlaying(false);
  };

  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHeader
        title="Recent calls"
        subtitle="Latest outbound activity"
        action={
          <Link
            href="/admin/recordings"
            className="group flex shrink-0 items-center gap-1 text-xs font-medium text-slate-400 transition-colors hover:text-neon-cyan"
          >
            View all calls <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
          </Link>
        }
      />

      {calls.length === 0 ? (
        <EmptyState
          icon={<PhoneCall className="h-5 w-5" />}
          title="No calls yet"
          description="Calls placed from the dialer will appear here with their outcome and recording."
        />
      ) : (
        <ul className="divide-y divide-white/[0.04]">
          {calls.map((c) => {
            const hasRec = !!c.recording_storage_path;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setSelected(c)}
                  className="group flex w-full flex-col gap-1.5 px-5 py-3 text-left outline-none transition-colors hover:bg-white/[0.025] focus-visible:bg-white/[0.04]"
                  aria-label={`View details for call with ${c.candidates?.full_name ?? 'deleted lead'}`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-100">
                        {c.candidates?.full_name ?? <span className="text-slate-500">Deleted lead</span>}
                      </p>
                      <p className="num truncate text-xs text-slate-500">{formatUSPhone(c.candidates?.phone_number) || '—'}</p>
                    </div>
                    <CallStatusBadge status={c.call_status} />
                  </div>
                  <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                    <p className="min-w-0 truncate">
                      {c.profiles?.full_name ?? c.profiles?.email ?? '—'}
                      <span className="mx-1.5 text-slate-700">·</span>
                      <time dateTime={c.created_at} title={formatDateTime(c.created_at, APP_TIMEZONE)}>
                        {relativeTime(c.created_at)}
                      </time>
                    </p>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="num text-slate-400">{formatDuration(c.duration_seconds)}</span>
                      <span title={hasRec ? 'Recording available' : 'No recording'} className={cn('flex items-center', hasRec ? 'text-neon-cyan' : 'text-slate-700')}>
                        {hasRec ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                      </span>
                      <Eye className="h-3.5 w-3.5 text-slate-600 transition-colors group-hover:text-slate-300" />
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={!!selected} onClose={close} title="Call details" className="max-w-lg">
        {selected && (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-white">{selected.candidates?.full_name ?? 'Deleted lead'}</p>
                <p className="num text-sm text-slate-500">{formatUSPhone(selected.candidates?.phone_number) || '—'}</p>
              </div>
              <CallStatusBadge status={selected.call_status} />
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-xl border hairline bg-white/[0.02] p-4">
              <Detail label="Sales rep">{selected.profiles?.full_name ?? selected.profiles?.email ?? '—'}</Detail>
              <Detail label="Duration">
                <span className="num">{formatDuration(selected.duration_seconds)}</span>
              </Detail>
              <Detail label="Date & time">{formatDateTime(selected.created_at, APP_TIMEZONE)}</Detail>
              <Detail label="Disposition">{selected.disposition ?? <span className="text-slate-600">—</span>}</Detail>
              {selected.hangup_cause && <Detail label="Hangup cause">{selected.hangup_cause}</Detail>}
              {selected.notes && (
                <div className="col-span-2">
                  <Detail label="Notes">
                    <span className="whitespace-pre-wrap text-slate-300">{selected.notes}</span>
                  </Detail>
                </div>
              )}
            </dl>

            {selected.recording_storage_path ? (
              playing ? (
                <AudioPlayer
                  callLogId={selected.id}
                  title={selected.candidates?.full_name ?? 'Deleted lead'}
                  onClose={() => setPlaying(false)}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setPlaying(true)}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] text-sm font-medium text-slate-200 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] active:scale-[0.99]"
                >
                  <Play className="h-4 w-4" /> Play recording
                </button>
              )
            ) : (
              <p className="flex items-center gap-2 rounded-xl border border-dashed border-white/[0.08] px-4 py-3 text-xs text-slate-500">
                <MicOff className="h-3.5 w-3.5" /> No recording is available for this call.
              </p>
            )}

            <Link
              href="/admin/recordings"
              className="flex items-center justify-center gap-2 text-xs font-medium text-slate-400 transition-colors hover:text-neon-cyan"
            >
              <AudioLines className="h-3.5 w-3.5" /> Open in Call Audit
            </Link>
          </div>
        )}
      </Modal>
    </Card>
  );
}
