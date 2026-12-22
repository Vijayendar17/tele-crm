import { requirePageRole } from '@/lib/auth';
import { loadPipelineLeads } from '@/lib/pipeline';
import { PageHeader } from '@/components/ui/Card';
import { PipelineBoard } from '@/components/pipeline/PipelineBoard';

export const metadata = { title: 'My Pipeline' };
export const dynamic = 'force-dynamic';

export default async function SalesPipelinePage() {
  // RLS limits sales reps to the leads assigned to them.
  const { supabase } = await requirePageRole('sales');
  const { rows, failed } = await loadPipelineLeads(supabase, { includeEmail: false });

  return (
    <>
      <PageHeader title="My Pipeline" description="Your assigned leads, grouped by where they are in the pipeline." />
      <PipelineBoard leads={rows} loadFailed={failed} />
    </>
  );
}
