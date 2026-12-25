'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AudioLines, Clock, Download, Mic, MicOff, Phone, Play } from 'lucide-react';
import { APP_TIMEZONE } from '@/lib/constants';
import { formatUSPhone } from '@/lib/phone';
import { cn, formatDateTime, formatDuration, relativeTime } from '@/lib/utils';
import { Card, CardHeader, EmptyState } from '@/components/ui/Card';
import { CallStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { AudioPlayer, downloadRecording } from './AudioPlayer';

export interface RepCallRow {
  id: string;
  call_status: string;
  disposition?: string | null;
  notes?: string | null;
  duration_seconds: number | null;
  created_at: string;
  recording_storage_path: string | null;
  candidates: { full_name: string; phone_number: string } | null;
}

export function LastCallRecordingCard({
  repId,
  repName,
  lastRecordedCall,
}: {
  repId: string;
  repName: string;
  lastRecordedCall: RepCallRow | null;
}) {
  const toast = useToast();
  const [playerOpen, setPlayerOpen] = useState(false);

  return (
    <Card className="mt-6 overflow-hidden">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <AudioLines className="h-4 w-4 text-neon-cyan" />
            Last sales call recording
          </span>
        }
        subtitle={`Most recent recorded call placed by ${repName}`}
        action={
          <Link
            href={`/admin/recordings?rep=${encodeURIComponent(repId)}`}
            className="shrink-0 text-xs font-medium text-slate-400 transition-colors hover:text-neon-cyan"
          >
            All recordings →
          </Link>
        }
      />

      {!lastRecordedCall ? (
        <div className="flex flex-col items-center justify-between gap-3 px-5 py-8 text-center sm:flex-row sm:text-left">
          <div className="flex items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border hairline bg-white/[0.02] text-slate-500">
              <MicOff className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-medium text-slate-200">No recorded calls yet</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Once {repName} completes a recorded outbound call, it will appear here for instant playback.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="truncate text-base font-semibold text-white">
                  {lastRecordedCall.candidates?.full_name ?? 'Deleted lead'}
                </p>
                <CallStatusBadge status={lastRecordedCall.call_status} />
                {lastRecordedCall.disposition && (
                  <span className="rounded-md bg-neon-cyan/10 px-2 py-0.5 text-[11px] font-medium text-neon-cyan">
                    {lastRecordedCall.disposition}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                <span className="num inline-flex items-center gap-1.5 text-slate-300">
                  <Phone className="h-3.5 w-3.5 text-slate-500" />
                  {formatUSPhone(lastRecordedCall.candidates?.phone_number)}
                </span>
                <span className="num inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  Duration: <strong className="font-medium text-slate-200">{formatDuration(lastRecordedCall.duration_seconds)}</strong>
                </span>
                <span className="text-slate-500">
                  {formatDateTime(lastRecordedCall.created_at, APP_TIMEZONE)} ({relativeTime(lastRecordedCall.created_at)})
                </span>
              </div>

              {lastRecordedCall.notes && (
                <p className="whitespace-pre-wrap break-words pt-0.5 text-xs text-slate-400">{lastRecordedCall.notes}</p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {!playerOpen && (
                <Button size="sm" variant="primary" onClick={() => setPlayerOpen(true)}>
                  <Play className="h-3.5 w-3.5" /> Play recording
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadRecording(lastRecordedCall.id).catch((e) =>
                    toast(e instanceof Error ? e.message : 'Download failed', 'error'),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> Download
              </Button>
            </div>
          </div>

          {playerOpen && (
            <AudioPlayer
              key={lastRecordedCall.id}
              callLogId={lastRecordedCall.id}
              title={lastRecordedCall.candidates?.full_name ?? 'Deleted lead'}
              subtitle={`${formatUSPhone(lastRecordedCall.candidates?.phone_number)} · ${formatDateTime(lastRecordedCall.created_at, APP_TIMEZONE)}`}
              onClose={() => setPlayerOpen(false)}
            />
          )}
        </div>
      )}
    </Card>
  );
}

export function RepRecentCallsCard({
  repId,
  rangeLabel,
  calls,
}: {
  repId: string;
  rangeLabel: string;
  calls: RepCallRow[];
}) {
  const toast = useToast();
  const [playing, setPlaying] = useState<RepCallRow | null>(null);

  return (
    <div className="mt-6 space-y-4">
      {playing && (
        <div className="sticky top-16 z-30 lg:top-4">
          <AudioPlayer
            key={playing.id}
            callLogId={playing.id}
            title={playing.candidates?.full_name ?? 'Deleted lead'}
            subtitle={`${formatUSPhone(playing.candidates?.phone_number)} · ${formatDateTime(playing.created_at, APP_TIMEZONE)}`}
            onClose={() => setPlaying(null)}
          />
        </div>
      )}

      <Card className="overflow-hidden">
        <CardHeader
          title="Recent calls"
          subtitle={`Last ${calls.length || 20} calls · ${rangeLabel.toLowerCase()}`}
          action={
            <Link
              href={`/admin/recordings?rep=${encodeURIComponent(repId)}`}
              className="text-xs font-medium text-slate-400 transition-colors hover:text-neon-cyan"
            >
              Full call audit →
            </Link>
          }
        />
        {calls.length === 0 ? (
          <EmptyState title="No calls in this period" description="Calls placed by this rep will show up here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px]">
              <thead>
                <tr className="border-b hairline">
                  <th className="table-head">Date</th>
                  <th className="table-head">Candidate</th>
                  <th className="table-head">Status</th>
                  <th className="table-head">Disposition &amp; notes</th>
                  <th className="table-head text-right">Duration</th>
                  <th className="table-head text-right">Recording</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {calls.map((c) => (
                  <tr
                    key={c.id}
                    className={cn(
                      'transition-colors hover:bg-white/[0.02]',
                      playing?.id === c.id && 'bg-neon-cyan/[0.04]',
                    )}
                  >
                    <td className="table-cell whitespace-nowrap text-xs text-slate-400">
                      {formatDateTime(c.created_at, APP_TIMEZONE)}
                    </td>
                    <td className="table-cell">
                      <p className="text-sm font-medium text-slate-100">
                        {c.candidates?.full_name ?? <span className="text-slate-500">Deleted lead</span>}
                      </p>
                      <p className="num text-xs text-slate-500">{formatUSPhone(c.candidates?.phone_number)}</p>
                    </td>
                    <td className="table-cell">
                      <CallStatusBadge status={c.call_status} />
                    </td>
                    <td className="table-cell max-w-[280px]">
                      {c.disposition && <span className="mr-2 text-xs font-medium text-neon-cyan">{c.disposition}</span>}
                      {c.notes ? (
                        <span className="text-xs text-slate-400">{c.notes}</span>
                      ) : !c.disposition ? (
                        <span className="text-xs text-slate-600">—</span>
                      ) : null}
                    </td>
                    <td className="table-cell num text-right text-xs text-slate-300">
                      {formatDuration(c.duration_seconds)}
                    </td>
                    <td className="table-cell">
                      <div className="flex justify-end gap-1">
                        {c.recording_storage_path ? (
                          <>
                            <Button
                              size="sm"
                              variant={playing?.id === c.id ? 'primary' : 'secondary'}
                              onClick={() => setPlaying(c)}
                            >
                              <Play className="h-3.5 w-3.5" /> Play
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label="Download recording"
                              onClick={() =>
                                downloadRecording(c.id).catch((e) =>
                                  toast(e instanceof Error ? e.message : 'Download failed', 'error'),
                                )
                              }
                            >
                              <Download className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                            <Mic className="h-3.5 w-3.5 opacity-40" /> None
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
