import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSignalWireWebhookAuthorized } from '@/lib/signalwire';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/webhooks/signalwire/incoming?incoming_call_id=<uuid>
 * Call-state callbacks for the forwarded leg of an incoming call
 * (SignalWire number → SIGNALWIRE_INBOUND_FORWARD_NUMBER). Updates `incoming_calls`.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (!isSignalWireWebhookAuthorized(req.headers, req.nextUrl, rawBody)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get('incoming_call_id');
  if (!isUuid(id)) return NextResponse.json({ received: true });

  let payload: Record<string, any>;
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const c = (
    payload.params && typeof payload.params === 'object'
      ? payload.params
      : payload.call && typeof payload.call === 'object'
        ? payload.call
        : payload
  ) as Record<string, any>;
  const state = String(c.call_state ?? payload.call_state ?? payload.state ?? '').toLowerCase();
  if (!state || state === 'created' || state === 'ringing') return NextResponse.json({ received: true });

  const db = createAdminClient();
  try {
    const { data: row } = await db
      .from('incoming_calls')
      .select('id, answered_at, ended_at')
      .eq('id', id)
      .maybeSingle();
    if (!row || row.ended_at) return NextResponse.json({ received: true });

    const now = new Date().toISOString();

    if (state === 'answered') {
      await db.from('incoming_calls').update({ status: 'answered', answered_at: now }).eq('id', id);
      return NextResponse.json({ received: true });
    }

    // ended / any terminal state
    const cause: string | null =
      [c.hangup_cause, c.end_reason, c.reason, payload.reason, state].find(
        (v) => typeof v === 'string' && v.trim().length > 0,
      ) ?? null;
    const reported = Number(c.duration ?? payload.duration);
    let duration = Number.isFinite(reported) && reported >= 0 ? Math.round(reported) : 0;
    if (!duration && row.answered_at) {
      duration = Math.max(0, Math.round((Date.now() - new Date(row.answered_at).getTime()) / 1000));
    }
    const answered = Boolean(row.answered_at) || duration > 0;
    const lc = (cause ?? '').toLowerCase();
    const status = answered ? 'completed' : lc.includes('busy') ? 'busy' : lc.includes('fail') || lc.includes('error') ? 'failed' : 'missed';

    await db
      .from('incoming_calls')
      .update({ status, hangup_cause: cause, ended_at: now, duration_seconds: answered ? duration : 0 })
      .eq('id', id);
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[signalwire-incoming] failed', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
