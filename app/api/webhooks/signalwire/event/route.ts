import { NextResponse, type NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSignalWireWebhookAuthorized, mapSignalWireCallStatus } from '@/lib/signalwire';
import { TERMINAL_CALL_STATUSES, type CallStatus } from '@/lib/constants';
import { isUuid } from '@/lib/utils';
import type { CallLog } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/webhooks/signalwire/event
 * Receives SignalWire SWML `connect` call-state callbacks (`created`, `ringing`,
 * `answered`, `ended`) for the outbound PSTN leg to the candidate.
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

  const callObj = (
    payload.params && typeof payload.params === 'object'
      ? payload.params
      : payload.call && typeof payload.call === 'object'
        ? payload.call
        : payload
  ) as Record<string, any>;
  const state = String(callObj.call_state ?? payload.call_state ?? payload.state ?? '').toLowerCase();
  if (!state || state === 'created') {
    return NextResponse.json({ received: true });
  }

  const queryLogId = req.nextUrl.searchParams.get('call_log_id');
  const db = createAdminClient();

  try {
    const log = await resolveCallLog(db, isUuid(queryLogId) ? queryLogId : null, callObj);
    if (!log) return NextResponse.json({ received: true });

    const callId = typeof callObj.call_id === 'string' ? callObj.call_id : null;
    if (callId && !log.telnyx_call_control_id) {
      await db.from('call_logs').update({ telnyx_call_control_id: callId }).eq('id', log.id);
    }

    const occurredAt = toIsoTimestamp(callObj.timestamp ?? payload.timestamp) ?? new Date().toISOString();

    if (state === 'ringing') {
      if (log.call_status === 'initiated') {
        await db.from('call_logs').update({ call_status: 'ringing' }).eq('id', log.id).eq('call_status', 'initiated');
      }
      return NextResponse.json({ received: true });
    }

    if (state === 'answered') {
      await db
        .from('call_logs')
        .update({
          call_status: 'answered',
          answered_at: log.answered_at ?? occurredAt,
        })
        .eq('id', log.id)
        .is('ended_at', null);
      return NextResponse.json({ received: true });
    }

    if (state === 'ended' || (TERMINAL_CALL_STATUSES as readonly string[]).includes(state)) {
      if (log.ended_at) return NextResponse.json({ received: true });

      const endedAt = toIsoTimestamp(callObj.end_time ?? payload.end_time) ?? occurredAt;

      let duration = 0;
      const reportedDuration = Number(callObj.duration ?? payload.duration);
      if (Number.isFinite(reportedDuration) && reportedDuration >= 0) {
        duration = Math.round(reportedDuration);
      } else if (log.answered_at) {
        duration = Math.max(
          0,
          Math.round((new Date(endedAt).getTime() - new Date(log.answered_at).getTime()) / 1000),
        );
      }

      const cause: string | null =
        [callObj.hangup_cause, callObj.end_reason, callObj.reason, payload.reason, state].find(
          (v) => typeof v === 'string' && v.trim().length > 0,
        ) ?? null;

      const wasAnswered = Boolean(log.answered_at) || duration > 0;
      const finalStatus: CallStatus = mapSignalWireCallStatus(state, wasAnswered, cause ?? undefined);

      await db
        .from('call_logs')
        .update({
          call_status: finalStatus,
          hangup_cause: cause,
          ended_at: endedAt,
          ...(wasAnswered && !log.answered_at
            ? {
                answered_at: toIsoTimestamp(callObj.answer_time ?? callObj.start_time) ?? occurredAt,
              }
            : {}),
          duration_seconds: Math.max(duration, log.duration_seconds ?? 0),
        })
        .eq('id', log.id);

      if (log.candidate_id) {
        await db.from('candidates').update({ last_called_at: endedAt }).eq('id', log.candidate_id);
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[signalwire-event] failed', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}

function toIsoTimestamp(raw: unknown): string | null {
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    // SignalWire SWML sometimes sends UNIX seconds as float
    const ms = raw > 1e12 ? raw : raw * 1000;
    return new Date(ms).toISOString();
  }
  return null;
}

async function resolveCallLog(
  db: SupabaseClient,
  queryLogId: string | null,
  callObj: Record<string, any>,
): Promise<CallLog | null> {
  if (queryLogId) {
    const { data } = await db.from('call_logs').select('*').eq('id', queryLogId).maybeSingle();
    if (data) return data as CallLog;
  }

  const callId = typeof callObj.call_id === 'string' ? callObj.call_id : null;
  if (callId) {
    const { data } = await db
      .from('call_logs')
      .select('*')
      .or(`telnyx_call_control_id.eq.${callId},telnyx_call_session_id.eq.${callId}`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) return data as CallLog;
  }

  return null;
}
