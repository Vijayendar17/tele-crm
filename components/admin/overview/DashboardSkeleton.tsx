import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';

function KpiSkeleton() {
  return (
    <div className="glass flex min-h-[132px] flex-col p-5">
      <div className="flex items-center justify-between">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-8 w-8" />
      </div>
      <Skeleton className="mt-4 h-7 w-20" />
      <Skeleton className="mt-4 h-3 w-32" />
    </div>
  );
}

function RowsSkeleton({ rows, tall }: { rows: number; tall?: boolean }) {
  return (
    <div className="divide-y divide-white/[0.04]">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-5 py-3.5">
          <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/2" />
            <Skeleton className={tall ? 'h-3 w-3/4' : 'h-3 w-1/3'} />
          </div>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  );
}

/** Mirrors the layout of the loaded dashboard to avoid layout shift. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <div className="grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <KpiSkeleton key={i} />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <Skeleton className="h-4 w-28" />
          <div className="mt-5 flex gap-6">
            <Skeleton className="h-10 w-16" />
            <Skeleton className="h-10 w-16" />
            <Skeleton className="h-10 w-16" />
          </div>
          <Skeleton className="mt-5 h-[240px] w-full" />
        </Card>
        <Card className="space-y-5 p-5">
          <Skeleton className="h-4 w-20" />
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-1.5 w-full" />
            </div>
          ))}
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <div className="border-b hairline px-5 py-4">
            <Skeleton className="h-4 w-32" />
          </div>
          <RowsSkeleton rows={4} />
        </Card>
        <Card className="xl:col-span-2">
          <div className="border-b hairline px-5 py-4">
            <Skeleton className="h-4 w-28" />
          </div>
          <RowsSkeleton rows={5} tall />
        </Card>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
