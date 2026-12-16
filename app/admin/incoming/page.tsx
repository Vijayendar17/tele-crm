import { PhoneIncoming } from 'lucide-react';
import { requirePageRole } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { formatUSPhone } from '@/lib/phone';
import { formatDateTime, formatDuration, relativeTime } from '@/lib/utils';
import { Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { NotifyRepButton } from '@/components/admin/NotifyRepButton';

export const metadata = { title: 'Incoming Calls' };
export const dynamic = 'force-dynamic';

const STATUS_STYLE: Record<string, string> = {
  ringing: 'bg-sky-400/10 text-sky-300 ring-sky-400/20',
  answered: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/20',
  completed: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/20',
  missed: 'bg-red-500/10 text-red-400 ring-red-500/30',
  busy: 'bg-amber-400/10 text-amber-300 ring-amber-400/20',
  failed: 'bg-red-500/10 text-red-400 ring-red-500/30',
};

interface IncomingCall {
  id: string;
  from_number: string | null;
  forwarded_to: string | null;
  status: string;
  duration_seconds: number | null;
  rep_notified_at: string | null;
  created_at: string;
}

function showPhone(n: string | null) {
  if (!n) return 'Unknown';
  const f = formatUSPhone(n);
  return f || n;
}

export default async function IncomingPage() {
  const { supabase } = await requirePageRole('admin');

  const { data, error } = await supabase
    .from('incoming_calls')
    .select('id, from_number, forwarded_to, status, duration_seconds, rep_notified_at, created_at')
    .order('created_at', { ascending: false })
    .limit(200);
  const calls = (data ?? []) as IncomingCall[];

  // Match callers to leads by phone number (stored as E.164).
  const numbers = [...new Set(calls.map((c) => c.from_number).filter((n): n is string => !!n))];
  const leadByPhone = new Map<string, { name: string; rep: string | null }>();
  if (numbers.length) {
    const { data: leads } = await createAdminClient()
      .from('candidates')
      .select('id, full_name, phone_number, assigned:profiles!candidates_assigned_to_fkey(full_name)')
      .in('phone_number', numbers);
    for (const l of (leads ?? []) as any[]) {
      leadByPhone.set(l.phone_number, { name: l.full_name ?? 'Lead', rep: l.assigned?.full_name ?? null });
    }
  }

  const missed = calls.filter((c) => c.status === 'missed').length;

  return (
    <>
      <PageHeader
        title="Incoming Calls"
        description="Calls received on your Twilio number. Callers are matched to leads by phone number; the lead's rep is emailed automatically when a call is missed."
      />
      <Card className="overflow-hidden">
        <CardHeader
          title="Recent incoming calls"
          subtitle={`${calls.length} shown${missed ? ` · ${missed} missed` : ''}`}
        />
        {error ? (
          <p className="px-5 py-6 text-sm font-medium text-red-400">
            Could not load incoming calls: {error.message}. If the table is missing, run supabase/incoming_calls.sql in the Supabase SQL editor.
          </p>
        ) : calls.length === 0 ? (
          <EmptyState
            icon={<PhoneIncoming className="h-5 w-5" />}
            title="No incoming calls yet"
            description="Calls to your Twilio number will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px]">
              <thead>
                <tr className="border-b hairline">
                  <th className="table-head">Caller</th>
                  <th className="table-head">Lead</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Duration</th>
                  <th className="table-head">Forwarded to</th>
                  <th className="table-head text-right">Received</th>
                  <th className="table-head text-right">Rep</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {calls.map((c) => {
                  const lead = c.from_number ? leadByPhone.get(c.from_number) : undefined;
                  return (
                    <tr key={c.id} className="hover:bg-white/[0.02]">
                      <td className="table-cell font-mono text-slate-100">{showPhone(c.from_number)}</td>
                      <td className="table-cell">
                        {lead ? (
                          <div>
                            <p className="text-slate-100">{lead.name}</p>
                            {lead.rep && <p className="text-xs text-slate-500">Rep: {lead.rep}</p>}
                          </div>
                        ) : (
                          <span className="text-slate-500">Not a lead</span>
                        )}
                      </td>
                      <td className="table-cell">
                        <Badge className={STATUS_STYLE[c.status]}>{c.status}</Badge>
                      </td>
                      <td className="table-cell text-right font-mono">{c.duration_seconds ? formatDuration(c.duration_seconds) : '—'}</td>
                      <td className="table-cell font-mono text-slate-400">{c.forwarded_to ? showPhone(c.forwarded_to) : '—'}</td>
                      <td className="table-cell text-right" title={formatDateTime(c.created_at)}>
                        {relativeTime(c.created_at)}
                      </td>
                      <td className="table-cell text-right">
                        {lead?.rep ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <NotifyRepButton incomingId={c.id} notified={!!c.rep_notified_at} />
                            {c.rep_notified_at && (
                              <span className="text-[11px] text-emerald-300" title={formatDateTime(c.rep_notified_at)}>
                                Notified {relativeTime(c.rep_notified_at)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
