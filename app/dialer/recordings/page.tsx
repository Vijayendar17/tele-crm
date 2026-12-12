import { requirePageRole } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { PageHeader } from '@/components/ui/Card';
import { MyRecordings, type MyRecording } from '@/components/dialer/MyRecordings';

export const metadata = { title: 'My Recordings' };
export const dynamic = 'force-dynamic';

const LIMIT = 200;

export default async function MyRecordingsPage() {
  const { user } = await requirePageRole('sales');

  // Reps have no RLS read access to call_logs, so read with the service role,
  // strictly filtered to this rep's own calls. Storage paths never reach the browser.
  const db = createAdminClient();
  const { data, error } = await db
    .from('call_logs')
    .select('id, created_at, duration_seconds, call_status, disposition, candidates(full_name, phone_number)')
    .eq('sales_rep_id', user.id)
    .not('recording_storage_path', 'is', null)
    .order('created_at', { ascending: false })
    .limit(LIMIT);
  if (error) console.error('[dialer/recordings]', error);

  const rows: MyRecording[] = (data ?? []).map((r) => {
    const c = (Array.isArray(r.candidates) ? r.candidates[0] : r.candidates) as
      | { full_name: string | null; phone_number: string | null }
      | null
      | undefined;
    return {
      id: r.id as string,
      created_at: r.created_at as string,
      duration_seconds: r.duration_seconds as number | null,
      call_status: r.call_status as string,
      disposition: (r.disposition as string | null) ?? null,
      lead_name: c?.full_name ?? null,
      lead_phone: c?.phone_number ?? null,
    };
  });

  return (
    <>
      <PageHeader
        title="My Recordings"
        description={`Listen back to your own recorded calls (latest ${LIMIT}). Only you and admins can hear them.`}
      />
      <MyRecordings rows={rows} loadFailed={Boolean(error)} />
    </>
  );
}
