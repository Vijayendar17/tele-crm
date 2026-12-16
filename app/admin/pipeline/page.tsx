import { requirePageRole } from '@/lib/auth';
import { loadPipelineLeads } from '@/lib/pipeline';
import { PageHeader } from '@/components/ui/Card';
import { PipelineBoard } from '@/components/pipeline/PipelineBoard';
import { PipelineSheet } from '@/components/pipeline/PipelineSheet';

export const metadata = { title: 'Pipeline' };
export const dynamic = 'force-dynamic';

export default async function AdminPipelinePage() {
  const { supabase } = await requirePageRole('admin');
  const [{ rows, failed }, { data: reps }] = await Promise.all([
    loadPipelineLeads(supabase),
    supabase.from('profiles').select('id, full_name, email').eq('role', 'sales').order('full_name'),
  ]);

  return (
    <>
      <PageHeader title="Pipeline" description="Everyone in the CRM, grouped by where they are in the pipeline." />
      <PipelineBoard leads={rows} reps={reps ?? []} loadFailed={failed} />
      <PipelineSheet />
    </>
  );
}
