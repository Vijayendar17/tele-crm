import { requirePageRole } from '@/lib/auth';
import { isUuid } from '@/lib/utils';
import { PageHeader } from '@/components/ui/Card';
import { RecordingsTable } from '@/components/admin/RecordingsTable';

export const metadata = { title: 'Call Audit' };

export default async function RecordingsPage({
  searchParams,
}: {
  searchParams: Promise<{ rep?: string }>;
}) {
  const { supabase } = await requirePageRole('admin');
  const sp = await searchParams;
  const initialRep = isUuid(sp.rep) ? sp.rep : '';
  const { data: reps } = await supabase
    .from('profiles')
    .select('id, full_name, email')
    .eq('role', 'sales')
    .order('full_name');
  return (
    <>
      <PageHeader
        title="Call Audit"
        description="Review every outbound call. Recordings stream via 60-second signed URLs from private storage."
      />
      <RecordingsTable reps={reps ?? []} initialRep={initialRep} />
    </>
  );
}
