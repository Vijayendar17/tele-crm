import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { RECORDINGS_BUCKET, SIGNED_URL_TTL_SECONDS } from '@/lib/constants';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/recordings/signed-url?id=<call_log_id>[&download=1]
 *
 * Admin-only. Generates a 60-second signed URL for a call recording.
 * - Role is verified here (403 for sales).
 * - The URL is created with the ADMIN'S OWN session, so the storage RLS policy
 *   (`call_recordings_admin_select`) is a second, independent gate.
 * - Callers pass a call_log id, never a raw storage path.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get('id');
  const download = req.nextUrl.searchParams.get('download') === '1';
  if (!isUuid(id)) return jsonError('id is required');

  const { data: log, error } = await auth.supabase
    .from('call_logs')
    .select('id, recording_storage_path, created_at, candidates(full_name)')
    .eq('id', id)
    .maybeSingle();
  if (error) return jsonError('Lookup failed', 500);
  if (!log?.recording_storage_path) return jsonError('Recording not found', 404);

  const candidate = (Array.isArray(log.candidates) ? log.candidates[0] : log.candidates) as
    | { full_name: string }
    | null
    | undefined;
  const safeName = (candidate?.full_name ?? 'call').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  const fileName = `${safeName}-${log.created_at.slice(0, 10)}-${log.id.slice(0, 8)}.mp3`;

  const { data, error: signError } = await auth.supabase.storage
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
