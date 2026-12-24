import { requirePageRole } from '@/lib/auth';
import { PageHeader } from '@/components/ui/Card';
import { MyCallbacks, type CallbackLead } from '@/components/dialer/MyCallbacks';

export const metadata = { title: 'My Callbacks' };
export const dynamic = 'force-dynamic';

export default async function MyCallbacksPage() {
  // RLS limits sales reps to the leads assigned to them.
  const { supabase } = await requirePageRole('sales');
  const { data, error } = await supabase
    .from('candidates')
    .select('id, full_name, phone_number, status, notes, follow_up_at, do_not_call')
    .not('follow_up_at', 'is', null)
    .eq('do_not_call', false)
    .order('follow_up_at', { ascending: true })
    .limit(1000);
  if (error) console.error('[dialer/callbacks]', error);

  return (
    <>
      <PageHeader title="My Callbacks" description="Leads you scheduled a follow-up call with, soonest first." />
      <MyCallbacks rows={(data ?? []) as CallbackLead[]} loadFailed={Boolean(error)} />
    </>
  );
}
