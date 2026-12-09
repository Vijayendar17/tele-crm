import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { downloadSignalWireRecording, isSignalWireWebhookAuthorized } from '@/lib/signalwire';
import { RECORDINGS_BUCKET } from '@/lib/constants';
import { isUuid } from '@/lib/utils';
import type { CallLog } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/webhooks/signalwire/recording
 * Invoked asynchronously by SignalWire once `record_call` finishes:
 *   1. Downloads the dual-channel MP3 from SignalWire using Project Basic Auth
 *   2. Uploads into our PRIVATE Supabase Storage `call-recordings` bucket
 *   3. Stores `recording_storage_path` + `recording_id` on `call_logs` (visible ONLY to admins)
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (!isSignalWireWebhookAuthorized(req.headers, req.nextUrl, rawBody)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let payload: Record<string, any>;
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const rec = (
    payload.params && typeof payload.params === 'object' ? payload.params : payload
  ) as Record<string, any>;

  const rawState = rec.state ?? payload.state;
  const state = typeof rawState === 'string' ? rawState.toLowerCase() : null;
  if (state && state !== 'finished') {
    return NextResponse.json({ received: true, skipped: state });
  }

  const recordingUrl: string | undefined =
    typeof rec.url === 'string'
      ? rec.url
      : typeof rec.recording_url === 'string'
        ? rec.recording_url
        : typeof payload.url === 'string'
          ? payload.url
          : typeof payload.recording_url === 'string'
            ? payload.recording_url
            : undefined;
  const recordingId: string | null =
    typeof rec.recording_id === 'string'
      ? rec.recording_id
      : typeof payload.recording_id === 'string'
        ? payload.recording_id
        : null;
  const callId: string | null =
    typeof rec.call_id === 'string'
      ? rec.call_id
      : typeof payload.call_id === 'string'
        ? payload.call_id
        : null;
  const queryLogId = req.nextUrl.searchParams.get('call_log_id');

  if (!recordingUrl) {
    return NextResponse.json({ received: true, skipped: 'no recording url' });
  }

  const db = createAdminClient();

  try {
    let log: CallLog | null = null;
    if (isUuid(queryLogId)) {
      const { data } = await db.from('call_logs').select('*').eq('id', queryLogId).maybeSingle();
      if (data) log = data as CallLog;
    }
    if (!log && callId) {
      const { data } = await db
        .from('call_logs')
        .select('*')
        .or(`telnyx_call_session_id.eq.${callId},telnyx_call_control_id.eq.${callId}`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) log = data as CallLog;
    }

    if (!log) {
      console.error('[signalwire-recording] no matching call_log found', {
        callLogId: queryLogId,
        callId,
        recordingId,
      });
      return NextResponse.json({ received: true });
    }

    // Idempotency: already ingested this recording.
    if (log.recording_storage_path && (!recordingId || log.telnyx_recording_id === recordingId)) {
      return NextResponse.json({ received: true, duplicate: true });
    }

    const audio = await downloadSignalWireRecording(recordingUrl);

    const created = new Date(log.created_at);
    const storagePath = `${created.getUTCFullYear()}/${String(created.getUTCMonth() + 1).padStart(2, '0')}/${log.id}.mp3`;

    const { error: uploadError } = await db.storage.from(RECORDINGS_BUCKET).upload(storagePath, audio, {
      contentType: 'audio/mpeg',
      upsert: true,
      cacheControl: '0',
    });
    if (uploadError) throw uploadError;

    const reportedDuration = Number(rec.duration ?? payload.duration);
    const recordingSeconds = Number.isFinite(reportedDuration) && reportedDuration >= 0
      ? Math.round(reportedDuration)
      : null;

    const { error: updateError } = await db
      .from('call_logs')
      .update({
        recording_storage_path: storagePath,
        telnyx_recording_id: recordingId,
        duration_seconds:
          recordingSeconds !== null
            ? Math.max(recordingSeconds, log.duration_seconds ?? 0)
            : log.duration_seconds,
      })
      .eq('id', log.id);
    if (updateError) throw updateError;

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[signalwire-recording] failed', err);
    return NextResponse.json({ error: 'Recording ingestion failed' }, { status: 500 });
  }
}
