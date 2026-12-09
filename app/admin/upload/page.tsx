import { requirePageRole } from '@/lib/auth';
import { PageHeader } from '@/components/ui/Card';
import { UploadWizard } from '@/components/admin/UploadWizard';

export const metadata = { title: 'Bulk Upload' };

export default async function UploadPage() {
  const { supabase } = await requirePageRole('admin');
  const { data: reps } = await supabase
    .from('profiles')
    .select('id, full_name, email')
    .eq('role', 'sales')
    .eq('is_active', true)
    .order('full_name');

  return (
    <>
      <PageHeader
        title="Bulk Upload"
        description="Import candidates from .xlsx or .csv. Phone numbers are normalized to E.164 (+1XXXXXXXXXX)."
      />
      <UploadWizard reps={reps ?? []} />
    </>
  );
}
