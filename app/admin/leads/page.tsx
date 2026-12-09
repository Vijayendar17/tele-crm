import { requirePageRole } from '@/lib/auth';
import { PageHeader } from '@/components/ui/Card';
import { LeadsManager } from '@/components/admin/LeadsManager';

export const metadata = { title: 'Leads' };

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; rep?: string }>;
}) {
  const { supabase } = await requirePageRole('admin');
  const sp = await searchParams;
  const { data: reps } = await supabase
    .from('profiles')
    .select('id, full_name, email, is_active')
    .eq('role', 'sales')
    .order('full_name');

  return (
    <>
      <PageHeader title="Leads" description="Search, filter, assign and manage every candidate in the CRM." />
      <LeadsManager reps={reps ?? []} initialStatus={sp.status ?? ''} initialRep={sp.rep ?? ''} />
    </>
  );
}
