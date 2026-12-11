import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  isSignalWireWebhookAuthorized,
  resolveWebhookBaseUrl,
  toE164,
} from '@/lib/signalwire';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function swmlSay(text: string) {
  return NextResponse.json({
    version: '1.0.0',
    sections: {
      main: [
        { answer: {} },
        { play: { url: `say:${text}` } },
      ],
    },
  });
}

/**
 * POST /api/webhooks/signalwire/swml
 * Returns a dynamic SignalWire Markup Language (SWML) document for:
 *   1. Outbound browser WebRTC calls initiated via `@signalwire/js` `client.dial(...)`
 *      → verifies `call_log_id` & rep ownership in Supabase, starts dual-channel MP3
 *        `record_call` (unless SIGNALWIRE_AUTO_RECORD=false), and bridges (`connect`)
 *        to the candidate's verified phone number using SIGNALWIRE_FROM_NUMBER.
 *   2. Inbound PSTN calls to SIGNALWIRE_FROM_NUMBER
 *      → logged in `incoming_calls`, then forwarded to SIGNALWIRE_INBOUND_FORWARD_NUMBER if set,
 *        else plays a callback notice.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (!isSignalWireWebhookAuthorized(req.headers, req.nextUrl, rawBody)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let body: Record<string, any> = {};
  if (rawBody) {
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }
  }

  const callObj = (body.call && typeof body.call === 'object' ? body.call : {}) as Record<string, any>;
  const varsObj = (body.vars && typeof body.vars === 'object' ? body.vars : {}) as Record<string, any>;
  const userVars = (
    varsObj.userVariables && typeof varsObj.userVariables === 'object'
      ? varsObj.userVariables
      : varsObj
  ) as Record<string, any>;

  const callLogId = isUuid(userVars.call_log_id) ? userVars.call_log_id : null;
  const candidateId = isUuid(userVars.candidate_id) ? userVars.candidate_id : null;
  const salesRepId = isUuid(userVars.sales_rep_id) ? userVars.sales_rep_id : null;

  // Inbound PSTN call directly to our SignalWire virtual number
  if (!callLogId && String(callObj.direction ?? '').toLowerCase() === 'inbound') {
    const forwardTo = process.env.SIGNALWIRE_INBOUND_FORWARD_NUMBER?.trim();
    const ownNumber = process.env.SIGNALWIRE_FROM_NUMBER?.trim();
    let forwardE164: string | null = null;
    if (forwardTo) {
      try {
        forwardE164 = toE164(forwardTo);
      } catch {
        console.warn('[signalwire-swml] invalid SIGNALWIRE_INBOUND_FORWARD_NUMBER');
      }
    }

    // Log the incoming call for the admin "Incoming" page. Never block the call on this.
    const incomingId = await logIncomingCall(callObj, forwardE164);
    const baseUrl = resolveWebhookBaseUrl(req.headers, req.nextUrl.origin);

    if (forwardE164) {
      return NextResponse.json({
        version: '1.0.0',
        sections: {
          main: [
            {
              connect: {
                to: forwardE164,
                // Caller ID shown on your phone: our SignalWire number (always allowed).
                ...(ownNumber ? { from: toE164(ownNumber) } : {}),
                timeout: 30,
                ...(incomingId
                  ? {
                      call_state_url: `${baseUrl}/api/webhooks/signalwire/incoming?incoming_call_id=${encodeURIComponent(incomingId)}`,
                      call_state_events: ['ringing', 'answered', 'ended'],
                    }
                  : {}),
              },
            },
            // Reached only if the forwarded leg was not answered.
            { answer: {} },
            {
              play: {
                url: 'say:Sorry, nobody is available right now. A representative will call you back shortly.',
              },
            },
          ],
        },
      });
    }

    if (incomingId) {
      await createAdminClient()
        .from('incoming_calls')
        .update({ status: 'missed', ended_at: new Date().toISOString() })
        .eq('id', incomingId);
    }
    return swmlSay(
      'Thank you for calling back. All of our representatives are currently assisting other candidates. A representative will reach back out to you shortly.',
    );
  }

  const fromNumber = process.env.SIGNALWIRE_FROM_NUMBER?.trim();
  if (!callLogId || !fromNumber) {
    return swmlSay('Unable to place outbound call. Call reference is missing.');
  }

  const db = createAdminClient();
  const { data: log } = await db
    .from('call_logs')
    .select('id, candidate_id, sales_rep_id, call_status, telnyx_call_session_id')
    .eq('id', callLogId)
    .maybeSingle();

  if (
    !log ||
    !log.candidate_id ||
    !log.sales_rep_id ||
    (candidateId && log.candidate_id !== candidateId) ||
    (salesRepId && log.sales_rep_id !== salesRepId)
  ) {
    console.warn('[signalwire-swml] rejected call_log mismatch', { callLogId, candidateId, salesRepId });
    return swmlSay('Call authorization failed.');
  }

  const { data: candidate } = await db
    .from('candidates')
    .select('*')
    .eq('id', log.candidate_id)
    .maybeSingle();

  if (!candidate || (candidate as { do_not_call?: boolean }).do_not_call) {
    return swmlSay('This candidate cannot be dialed.');
  }

  const baseUrl = resolveWebhookBaseUrl(req.headers, req.nextUrl.origin);
  const autoRecord = process.env.SIGNALWIRE_AUTO_RECORD !== 'false';
  const callId: string | null = typeof callObj.call_id === 'string' ? callObj.call_id : null;

  const logPatch: Record<string, unknown> = {};
  if (callId && !log.telnyx_call_session_id) {
    logPatch.telnyx_call_session_id = callId;
  }
  if (autoRecord) {
    logPatch.recording_requested_at = new Date().toISOString();
  }
  if (Object.keys(logPatch).length > 0) {
    await db.from('call_logs').update(logPatch).eq('id', log.id);
  }

  let toPhone: string;
  try {
    toPhone = toE164((candidate as { phone_number: string }).phone_number);
  } catch {
    return swmlSay('Candidate phone number is invalid.');
  }

  const mainActions: Record<string, unknown>[] = [];

  if (autoRecord) {
    mainActions.push({
      record_call: {
        format: 'mp3',
        stereo: true,
        direction: 'both',
        status_url: `${baseUrl}/api/webhooks/signalwire/recording?call_log_id=${encodeURIComponent(log.id)}`,
      },
    });
  }

  mainActions.push({
    connect: {
      answer_on_bridge: true,
      from: toE164(fromNumber),
      to: toPhone,
      call_state_url: `${baseUrl}/api/webhooks/signalwire/event?call_log_id=${encodeURIComponent(log.id)}`,
      call_state_events: ['created', 'ringing', 'answered', 'ended'],
    },
  });

  return NextResponse.json({
    version: '1.0.0',
    sections: {
      main: mainActions,
    },
  });
}

function pickNumber(...vals: unknown[]): string | null {
  for (const v of vals) {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      const n = o.number ?? o.e164 ?? o.address;
      if (typeof n === 'string' && n.trim()) return n.trim();
    }
  }
  return null;
}

async function logIncomingCall(callObj: Record<string, any>, forwardedTo: string | null): Promise<string | null> {
  try {
    const callId = typeof callObj.call_id === 'string' ? callObj.call_id : null;
    const row = {
      call_id: callId,
      from_number: pickNumber(callObj.from_number, callObj.from, callObj.device?.params?.from_number),
      to_number: pickNumber(callObj.to_number, callObj.to, callObj.device?.params?.to_number),
      forwarded_to: forwardedTo,
      status: 'ringing',
    };
    const db = createAdminClient();
    const { data, error } = callId
      ? await db.from('incoming_calls').upsert(row, { onConflict: 'call_id' }).select('id').single()
      : await db.from('incoming_calls').insert(row).select('id').single();
    if (error) throw error;
    return data.id as string;
  } catch (err) {
    console.error('[signalwire-swml] could not log incoming call', err);
    return null;
  }
}
