import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { RECORDINGS_BUCKET, SIGNED_URL_TTL_SECONDS } from '@/lib/constants';
import { isUuid } from '@/lib/utils';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/recordings/signed-url?id=<call_log_id>[&download=1]
 *
 * Generates a 60-second signed URL for a call recording.
 * - Admins: any recording; signed with the ADMIN'S OWN session, so the storage RLS
 *   policy (`call_recordings_admin_select`) is a second, independent gate.
 * - Sales reps: only recordings of their OWN calls (call_logs.sales_rep_id = them),
 *   playback only (no download). Reps have no RLS access to call_logs or storage,
 *   so this lookup and signing use the service-role client after that ownership check.
 * - Callers pass a call_log id, never a raw storage path.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiRole(['admin', 'sales']);
  if (!auth.ok) return auth.response;
  const isAdmin = auth.profile.role === 'admin';

  const id = req.nextUrl.searchParams.get('id');
  const download = req.nextUrl.searchParams.get('download') === '1';
  if (!isUuid(id)) return jsonError('id is required');
  if (download && !isAdmin) return jsonError('Forbidden', 403);

  const db = isAdmin ? auth.supabase : createAdminClient();
  let query = db
    .from('call_logs')
    .select('id, recording_storage_path, created_at, candidates(full_name)')
    .eq('id', id);
  if (!isAdmin) query = query.eq('sales_rep_id', auth.user.id);
  const { data: log, error } = await query.maybeSingle();
  if (error) return jsonError('Lookup failed', 500);
  if (!log?.recording_storage_path) return jsonError('Recording not found', 404);

  const candidate = (Array.isArray(log.candidates) ? log.candidates[0] : log.candidates) as
    | { full_name: string }
    | null
    | undefined;
  const safeName = (candidate?.full_name ?? 'call').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  const fileName = `${safeName}-${log.created_at.slice(0, 10)}-${log.id.slice(0, 8)}.mp3`;

  const { data, error: signError } = await db.storage
    .from(RECORDINGS_BUCKET)
    .createSignedUrl(log.recording_storage_path, SIGNED_URL_TTL_SECONDS, download ? { download: fileName } : undefined);

  if (signError || !data?.signedUrl) {
    console.error('[recordings/signed-url]', signError);
    return jsonError('Could not sign URL', 500);
  }

  return NextResponse.json(
    { url: data.signedUrl, expiresIn: SIGNED_URL_TTL_SECONDS },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}
