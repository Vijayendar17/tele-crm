import { NextResponse, type NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { isTwilioWebhookAuthorized, mapTwilioCallStatus, parseTwilioParams } from '@/lib/twilio';
import { isUuid } from '@/lib/utils';
import type { CallLog } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TERMINAL = new Set(['completed', 'busy', 'no-answer', 'failed', 'canceled']);

/**
 * POST /api/webhooks/twilio/status?call_log_id=<uuid>
 * Twilio <Number> status callbacks (`initiated`, `ringing`, `in-progress`, terminal)
 * for the outbound PSTN leg to the candidate.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const p = parseTwilioParams(rawBody);
  if (!isTwilioWebhookAuthorized(req.headers, req.nextUrl, p)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const state = (p.CallStatus ?? '').toLowerCase();
  if (!state || state === 'queued' || state === 'initiated') {
    return NextResponse.json({ received: true });
  }

  const queryLogId = req.nextUrl.searchParams.get('call_log_id');
  const db = createAdminClient();

  try {
    const log = await resolveCallLog(db, isUuid(queryLogId) ? queryLogId : null, p.CallSid ?? null);
    if (!log) return NextResponse.json({ received: true });

    if (p.CallSid && !log.telnyx_call_control_id) {
      await db.from('call_logs').update({ telnyx_call_control_id: p.CallSid }).eq('id', log.id);
    }

    const occurredAt = toIso(p.Timestamp) ?? new Date().toISOString();

    if (state === 'ringing') {
      if (log.call_status === 'initiated') {
        await db.from('call_logs').update({ call_status: 'ringing' }).eq('id', log.id).eq('call_status', 'initiated');
      }
      return NextResponse.json({ received: true });
    }

    if (state === 'in-progress' || state === 'answered') {
      await db
        .from('call_logs')
        .update({ call_status: 'answered', answered_at: log.answered_at ?? occurredAt })
        .eq('id', log.id)
        .is('ended_at', null);
      return NextResponse.json({ received: true });
    }

    if (TERMINAL.has(state)) {
      if (log.ended_at) return NextResponse.json({ received: true });

      const reported = Number(p.CallDuration);
      let duration = Number.isFinite(reported) && reported >= 0 ? Math.round(reported) : 0;
      if (!duration && log.answered_at) {
        duration = Math.max(0, Math.round((new Date(occurredAt).getTime() - new Date(log.answered_at).getTime()) / 1000));
      }
      const wasAnswered = state === 'completed' && (Boolean(log.answered_at) || duration > 0);
      const cause = [p.SipResponseCode ? `sip_${p.SipResponseCode}` : null, state].find(Boolean) ?? null;

      await db
        .from('call_logs')
        .update({
          call_status: mapTwilioCallStatus(state, wasAnswered),
          hangup_cause: cause,
          ended_at: occurredAt,
          ...(wasAnswered && !log.answered_at ? { answered_at: occurredAt } : {}),
          duration_seconds: Math.max(wasAnswered ? duration : 0, log.duration_seconds ?? 0),
        })
        .eq('id', log.id);

      if (log.candidate_id) {
        await db.from('candidates').update({ last_called_at: occurredAt }).eq('id', log.candidate_id);
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[twilio-status] failed', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}

function toIso(raw: string | undefined): string | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

async function resolveCallLog(db: SupabaseClient, queryLogId: string | null, callSid: string | null): Promise<CallLog | null> {
  if (queryLogId) {
    const { data } = await db.from('call_logs').select('*').eq('id', queryLogId).maybeSingle();
    if (data) return data as CallLog;
  }
  if (callSid && /^CA[0-9a-f]{32}$/i.test(callSid)) {
    const { data } = await db
      .from('call_logs')
      .select('*')
      .or(`telnyx_call_control_id.eq.${callSid},telnyx_call_session_id.eq.${callSid}`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) return data as CallLog;
  }
  return null;
}
