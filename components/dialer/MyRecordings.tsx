'use client';

import { useMemo, useState } from 'react';
import { Play, AudioLines, Search } from 'lucide-react';
import { APP_TIMEZONE } from '@/lib/constants';
import { formatUSPhone } from '@/lib/phone';
import { cn, formatDateTime, formatDuration } from '@/lib/utils';
import { Card, EmptyState } from '@/components/ui/Card';
import { CallStatusBadge } from '@/components/ui/Badge';
import { AudioPlayer } from '@/components/admin/AudioPlayer';

export interface MyRecording {
  id: string;
  created_at: string;
  duration_seconds: number | null;
  call_status: string;
  disposition: string | null;
  lead_name: string | null;
  lead_phone: string | null;
}

export function MyRecordings({ rows, loadFailed }: { rows: MyRecording[]; loadFailed: boolean }) {
  const [playing, setPlaying] = useState<MyRecording | null>(null);
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.lead_name ?? '').toLowerCase().includes(q) ||
        (digits.length >= 3 && (r.lead_phone ?? '').replace(/\D/g, '').includes(digits)),
    );
  }, [rows, search]);

  return (
    <div className="space-y-4">
      {playing && (
        <div className="sticky top-16 z-30 lg:top-4">
          <AudioPlayer
            key={playing.id}
            callLogId={playing.id}
            title={playing.lead_name ?? 'Deleted lead'}
            subtitle={formatDateTime(playing.created_at, APP_TIMEZONE)}
            onClose={() => setPlaying(null)}
            allowDownload={false}
          />
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="border-b hairline p-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              className="field pl-9"
              placeholder="Lead name or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<AudioLines className="h-5 w-5" />}
            title={loadFailed ? 'Could not load recordings' : rows.length ? 'No matching recordings' : 'No recordings yet'}
            description={
              loadFailed
                ? 'Please refresh the page.'
                : rows.length
                  ? 'Try a different name or number.'
                  : 'Answered calls you make are recorded and will show up here a minute or two after the call ends.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b hairline">
                  <th className="table-head">Date</th>
                  <th className="table-head">Lead</th>
                  <th className="table-head text-right">Duration</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Listen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filtered.map((r) => (
                  <tr key={r.id} className={cn('hover:bg-white/[0.02]', playing?.id === r.id && 'bg-neon-cyan/[0.04]')}>
                    <td className="table-cell whitespace-nowrap text-xs text-slate-400">
                      {formatDateTime(r.created_at, APP_TIMEZONE)}
                    </td>
                    <td className="table-cell">
                      <p className="text-slate-100">{r.lead_name ?? <span className="text-slate-500">Deleted lead</span>}</p>
                      <p className="font-mono text-[11px] text-slate-500">{formatUSPhone(r.lead_phone)}</p>
                      {r.disposition && <p className="text-xs font-medium text-neon-cyan">{r.disposition}</p>}
                    </td>
                    <td className="table-cell text-right font-mono text-xs">{formatDuration(r.duration_seconds)}</td>
                    <td className="table-cell">
                      <CallStatusBadge status={r.call_status} />
                    </td>
                    <td className="table-cell">
                      <div className="flex justify-end">
                        <button
                          onClick={() => setPlaying(r)}
                          className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-neon-cyan"
                          aria-label={`Play recording with ${r.lead_name ?? 'lead'}`}
                        >
                          <Play className="h-4 w-4" />
                        </button>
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
