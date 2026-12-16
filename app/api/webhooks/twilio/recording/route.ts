import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { downloadTwilioRecording, isTwilioWebhookAuthorized, parseTwilioParams } from '@/lib/twilio';
import { RECORDINGS_BUCKET } from '@/lib/constants';
import { isUuid } from '@/lib/utils';
import type { CallLog } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/webhooks/twilio/recording?call_log_id=<uuid>
 * Invoked by Twilio once the <Dial> recording is ready:
 *   1. Downloads the dual-channel MP3 from Twilio using the API key
 *   2. Uploads into our PRIVATE Supabase Storage `call-recordings` bucket
 *   3. Stores `recording_storage_path` + `recording_id` on `call_logs` (visible ONLY to admins)
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const p = parseTwilioParams(rawBody);
  if (!isTwilioWebhookAuthorized(req.headers, req.nextUrl, p)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const state = (p.RecordingStatus ?? '').toLowerCase();
  if (state && state !== 'completed') {
    return NextResponse.json({ received: true, skipped: state });
  }

  const recordingUrl = p.RecordingUrl;
  const recordingId = p.RecordingSid || null;
  const callSid = p.CallSid || null;
  const queryLogId = req.nextUrl.searchParams.get('call_log_id');

  if (!recordingUrl) return NextResponse.json({ received: true, skipped: 'no recording url' });

  const db = createAdminClient();

  try {
    let log: CallLog | null = null;
    if (isUuid(queryLogId)) {
      const { data } = await db.from('call_logs').select('*').eq('id', queryLogId).maybeSingle();
      if (data) log = data as CallLog;
    }
    if (!log && callSid && /^CA[0-9a-f]{32}$/i.test(callSid)) {
      const { data } = await db
        .from('call_logs')
        .select('*')
        .or(`telnyx_call_session_id.eq.${callSid},telnyx_call_control_id.eq.${callSid}`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) log = data as CallLog;
    }

    if (!log) {
      console.error('[twilio-recording] no matching call_log found', { callLogId: queryLogId, callSid, recordingId });
      return NextResponse.json({ received: true });
    }

    // Idempotency: already ingested this recording.
    if (log.recording_storage_path && (!recordingId || log.telnyx_recording_id === recordingId)) {
      return NextResponse.json({ received: true, duplicate: true });
    }

    const audio = await downloadTwilioRecording(recordingUrl);

    const created = new Date(log.created_at);
    const storagePath = `${created.getUTCFullYear()}/${String(created.getUTCMonth() + 1).padStart(2, '0')}/${log.id}.mp3`;

    const { error: uploadError } = await db.storage.from(RECORDINGS_BUCKET).upload(storagePath, audio, {
      contentType: 'audio/mpeg',
      upsert: true,
      cacheControl: '0',
    });
    if (uploadError) throw uploadError;

    const reported = Number(p.RecordingDuration);
    const recordingSeconds = Number.isFinite(reported) && reported >= 0 ? Math.round(reported) : null;

    const { error: updateError } = await db
      .from('call_logs')
      .update({
        recording_storage_path: storagePath,
        telnyx_recording_id: recordingId,
        duration_seconds:
          recordingSeconds !== null ? Math.max(recordingSeconds, log.duration_seconds ?? 0) : log.duration_seconds,
      })
      .eq('id', log.id);
    if (updateError) throw updateError;

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[twilio-recording] failed', err);
    return NextResponse.json({ error: 'Recording ingestion failed' }, { status: 500 });
  }
}
