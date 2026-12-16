import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isTwilioWebhookAuthorized, parseTwilioParams } from '@/lib/twilio';
import { isUuid } from '@/lib/utils';
import { notifyRepAboutIncomingCall } from '@/lib/incoming-notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/webhooks/twilio/incoming?incoming_call_id=<uuid>
 * Status callbacks for the forwarded leg of an incoming call
 * (Twilio number → TWILIO_INBOUND_FORWARD_NUMBER). Updates `incoming_calls`.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const p = parseTwilioParams(rawBody);
  if (!isTwilioWebhookAuthorized(req.headers, req.nextUrl, p)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get('incoming_call_id');
  if (!isUuid(id)) return NextResponse.json({ received: true });

  const state = (p.CallStatus ?? '').toLowerCase();
  if (!state || state === 'queued' || state === 'initiated' || state === 'ringing') {
    return NextResponse.json({ received: true });
  }

  const db = createAdminClient();
  try {
    const { data: row } = await db
      .from('incoming_calls')
      .select('id, answered_at, ended_at')
      .eq('id', id)
      .maybeSingle();
    if (!row || row.ended_at) return NextResponse.json({ received: true });

    const now = new Date().toISOString();

    if (state === 'in-progress' || state === 'answered') {
      await db.from('incoming_calls').update({ status: 'answered', answered_at: now }).eq('id', id);
      return NextResponse.json({ received: true });
    }

    // Terminal: completed / busy / no-answer / failed / canceled
    const reported = Number(p.CallDuration);
    let duration = Number.isFinite(reported) && reported >= 0 ? Math.round(reported) : 0;
    if (!duration && row.answered_at) {
      duration = Math.max(0, Math.round((Date.now() - new Date(row.answered_at).getTime()) / 1000));
    }
    const answered = state === 'completed' && (Boolean(row.answered_at) || duration > 0);
    const status = answered ? 'completed' : state === 'busy' ? 'busy' : state === 'failed' ? 'failed' : 'missed';

    await db
      .from('incoming_calls')
      .update({ status, hangup_cause: state, ended_at: now, duration_seconds: answered ? duration : 0 })
      .eq('id', id);

    // Missed call from a lead → email their assigned rep (never fails the webhook).
    if (status === 'missed') {
      const r = await notifyRepAboutIncomingCall(db, id).catch(() => null);
      if (r && !r.ok && r.status >= 500) console.warn('[twilio-incoming] rep not notified:', r.reason);
    }
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[twilio-incoming] failed', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
