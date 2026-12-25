'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { CalendarClock, Phone } from 'lucide-react';
import { APP_TIMEZONE } from '@/lib/constants';
import { formatUSPhone } from '@/lib/phone';
import { cn, formatDateTime, initials } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState } from '@/components/ui/Card';

export interface CallbackLead {
  id: string;
  full_name: string;
  phone_number: string;
  status: string;
  notes: string | null;
  follow_up_at: string;
  do_not_call: boolean;
}

const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: APP_TIMEZONE });

export function MyCallbacks({ rows, loadFailed }: { rows: CallbackLead[]; loadFailed: boolean }) {
  const groups = useMemo(() => {
    const now = Date.now();
    const today = dayKey(new Date());
    const overdue: CallbackLead[] = [];
    const todayList: CallbackLead[] = [];
    const upcoming: CallbackLead[] = [];
    for (const r of rows) {
      const t = new Date(r.follow_up_at);
      if (dayKey(t) === today) todayList.push(r);
      else if (t.getTime() < now) overdue.push(r);
      else upcoming.push(r);
    }
    return [
      { title: 'Overdue', tone: 'text-rose-300', items: overdue },
      { title: 'Today', tone: 'text-amber-300', items: todayList },
      { title: 'Upcoming', tone: 'text-slate-300', items: upcoming },
    ];
  }, [rows]);

  if (loadFailed) return <p className="text-sm text-rose-300">Could not load callbacks. Please refresh.</p>;
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<CalendarClock className="h-5 w-5" />}
        title="No callbacks scheduled"
        description="Set a follow-up time on a lead or in call wrap-up and it will show up here."
      />
    );
  }

  return (
    <div className="space-y-6">
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <section key={g.title} className="space-y-2">
              <h2 className={cn('text-sm font-medium', g.tone)}>
                {g.title} <span className="num text-slate-500">({g.items.length})</span>
              </h2>
              <Card className="divide-y divide-white/[0.05]">
                {g.items.map((l) => (
                  <div key={l.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/5 text-xs font-semibold text-slate-300">
                      {initials(l.full_name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-100">{l.full_name}</p>
                      <p className="font-mono text-xs text-slate-500">{formatUSPhone(l.phone_number)}</p>
                      {l.notes && <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-slate-500">{l.notes}</p>}
                    </div>
                    <p className="hidden items-center gap-1 text-xs text-slate-400 sm:flex">
                      <CalendarClock className="h-3.5 w-3.5" /> {formatDateTime(l.follow_up_at, APP_TIMEZONE)}
                    </p>
                    <Link href={`/dialer/leads?lead=${l.id}`} className="shrink-0">
                      <Button variant="primary">
                        <Phone className="h-3.5 w-3.5" /> Open
                      </Button>
                    </Link>
                  </div>
                ))}
              </Card>
            </section>
          ),
      )}
    </div>
  );
}
