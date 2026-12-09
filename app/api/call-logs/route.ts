import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/call-logs  { candidate_id }
 * Creates a call log for an outbound call. The INSERT runs with the rep's own
 * session, so the `call_logs_sales_insert_own` RLS policy is enforced
 * (sales_rep_id = auth.uid() AND candidate assigned to them).
 */
export async function POST(req: NextRequest) {
  const auth = await requireApiRole('sales');
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  const candidateId = body?.candidate_id;
  if (!isUuid(candidateId)) return jsonError('candidate_id is required');

  // RLS: returns a row only if the candidate is assigned to this rep.
  const { data: candidate } = await auth.supabase
    .from('candidates')
    .select('*')
    .eq('id', candidateId)
    .maybeSingle();
  if (!candidate) return jsonError('Candidate not found', 404);
  if ((candidate as { do_not_call?: boolean }).do_not_call) return jsonError('Candidate is marked Do Not Call', 400);

  // Generate the id here: sales users have no SELECT on call_logs, so we can't use RETURNING.
  const id = crypto.randomUUID();
  const { error } = await auth.supabase.from('call_logs').insert({
    id,
    candidate_id: candidateId,
    sales_rep_id: auth.user.id,
    call_status: 'initiated',
  });
  if (error) {
    console.error('[call-logs:create]', error);
    return jsonError('Could not create call log', 400);
  }

  // Bookkeeping field not editable by sales (guarded by trigger) → service role.
  await createAdminClient()
    .from('candidates')
    .update({ last_called_at: new Date().toISOString() })
    .eq('id', candidateId);

  return NextResponse.json({ id }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
