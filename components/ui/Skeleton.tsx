import { cn } from '@/lib/utils';

/** Subtle pulsing placeholder used for loading states. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-lg bg-white/[0.05]', className)} />;
}
