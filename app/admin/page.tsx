import { Suspense } from 'react';
import { requirePageRole } from '@/lib/auth';
import { PageHeader } from '@/components/ui/Card';
import { RangeSelect, RefreshButton } from '@/components/admin/overview/OverviewControls';
import { OverviewData, RANGES, type RangeKey } from '@/components/admin/overview/OverviewData';
import { DashboardSkeleton } from '@/components/admin/overview/DashboardSkeleton';

export const metadata = { title: 'Overview' };

export default async function AdminOverview({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { supabase } = await requirePageRole('admin');
  const sp = await searchParams;
  // Same `?range=` contract as before: today | 7d | 30d | 90d (default 30d).
  const rangeKey: RangeKey = sp.range && sp.range in RANGES ? (sp.range as RangeKey) : '30d';

  return (
    <>
      <PageHeader
        title="Overview"
        description="Monitor your sales pipeline and calling performance."
        action={
          <div className="flex items-center gap-2">
            <RangeSelect
              current={rangeKey}
              options={(Object.keys(RANGES) as RangeKey[]).map((k) => ({ key: k, label: RANGES[k].label }))}
            />
            <RefreshButton />
          </div>
        }
      />
      {/* Keyed by range so switching the filter shows the skeleton while new data streams in. */}
      <Suspense key={rangeKey} fallback={<DashboardSkeleton />}>
        <OverviewData supabase={supabase} rangeKey={rangeKey} />
      </Suspense>
    </>
  );
}
