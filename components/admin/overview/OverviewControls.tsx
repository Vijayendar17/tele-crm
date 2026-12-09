'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Calendar, Check, ChevronDown, Loader2, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/Toast';

export interface RangeOption {
  key: string;
  label: string;
}

/** Date range dropdown. Drives the existing `?range=` URL param (server-rendered). */
export function RangeSelect({ current, options }: { current: string; options: RangeOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useState(current);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => setOptimistic(current), [current]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const selected = options.find((o) => o.key === optimistic) ?? options[0]!;

  const choose = (key: string) => {
    setOpen(false);
    if (key === current) return;
    setOptimistic(key);
    startTransition(() => router.push(`${pathname}?range=${key}`));
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex h-9 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-[13px] font-medium text-slate-200 outline-none transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-neon-cyan/40"
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" /> : <Calendar className="h-3.5 w-3.5 text-slate-400" />}
        {selected.label}
        <ChevronDown className={cn('h-3.5 w-3.5 text-slate-500 transition-transform duration-150', open && 'rotate-180')} />
      </button>
      <ul
        role="listbox"
        aria-label="Date range"
        className={cn(
          'glass-strong absolute right-0 z-30 mt-2 w-40 origin-top-right p-1 transition-all duration-150',
          open ? 'visible scale-100 opacity-100' : 'invisible scale-95 opacity-0',
        )}
      >
        {options.map((o) => (
          <li key={o.key} role="option" aria-selected={o.key === optimistic}>
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => choose(o.key)}
              className={cn(
                'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                o.key === optimistic ? 'bg-white/[0.06] text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
              )}
            >
              {o.label}
              {o.key === optimistic && <Check className="h-3.5 w-3.5 text-neon-cyan" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Re-runs the server queries for the current page and confirms with a toast. */
export function RefreshButton() {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [clicked, setClicked] = useState(false);

  useEffect(() => {
    if (clicked && !pending) {
      setClicked(false);
      toast('Dashboard refreshed', 'success');
    }
  }, [clicked, pending, toast]);

  return (
    <button
      type="button"
      onClick={() => {
        setClicked(true);
        startTransition(() => router.refresh());
      }}
      disabled={pending}
      aria-label="Refresh dashboard"
      title="Refresh"
      className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03] text-slate-400 outline-none transition-all hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-slate-100 focus-visible:ring-2 focus-visible:ring-neon-cyan/40 active:scale-95 disabled:opacity-70"
    >
      <RefreshCw className={cn('h-3.5 w-3.5', pending && 'animate-spin')} />
    </button>
  );
}
