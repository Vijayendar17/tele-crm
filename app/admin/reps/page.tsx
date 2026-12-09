import { requirePageRole } from '@/lib/auth';
import { PageHeader } from '@/components/ui/Card';
import { RepsManager } from '@/components/admin/RepsManager';
import type { RepPerformance } from '@/lib/types';

export const metadata = { title: 'Sales Reps' };

export default async function RepsPage() {
  const { supabase, user } = await requirePageRole('admin');
  const { data } = await supabase.rpc('admin_rep_performance', {
    p_since: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
  });
  return (
    <>
      <PageHeader title="Sales Reps" description="Provision accounts, reset passwords and control access." />
      <RepsManager initialReps={(data ?? []) as RepPerformance[]} currentUserId={user.id} />
    </>
  );
}
