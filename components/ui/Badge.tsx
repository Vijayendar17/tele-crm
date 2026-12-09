import { cn } from '@/lib/utils';

const statusStyles: Record<string, string> = {
  New: 'text-sky-300 bg-sky-400/10 ring-sky-400/20',
  Contacted: 'text-slate-300 bg-slate-400/10 ring-slate-400/20',
  'Follow-up': 'text-amber-300 bg-amber-400/10 ring-amber-400/20',
  Interested: 'text-emerald-300 bg-emerald-400/10 ring-emerald-400/20',
  Closed: 'text-violet-300 bg-violet-400/10 ring-violet-400/20',
  'Not Interested': 'text-rose-300 bg-rose-400/10 ring-rose-400/20',
};

const callStyles: Record<string, string> = {
  initiated: 'text-slate-300 bg-slate-400/10 ring-slate-400/20',
  ringing: 'text-sky-300 bg-sky-400/10 ring-sky-400/20',
  answered: 'text-cyan-300 bg-cyan-400/10 ring-cyan-400/20',
  completed: 'text-emerald-300 bg-emerald-400/10 ring-emerald-400/20',
  'no-answer': 'text-amber-300 bg-amber-400/10 ring-amber-400/20',
  busy: 'text-orange-300 bg-orange-400/10 ring-orange-400/20',
  rejected: 'text-rose-300 bg-rose-400/10 ring-rose-400/20',
  canceled: 'text-slate-400 bg-slate-400/10 ring-slate-400/20',
  failed: 'text-rose-300 bg-rose-400/10 ring-rose-400/20',
};

export function Badge({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset',
        className ?? 'bg-white/5 text-slate-300 ring-white/10',
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge className={statusStyles[status]}>{status}</Badge>;
}

export function CallStatusBadge({ status }: { status: string }) {
  return (
    <Badge className={callStyles[status]}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />
      {status.replace('-', ' ')}
    </Badge>
  );
}
