import { NextResponse, after, type NextRequest } from 'next/server';
import twilio from 'twilio';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  isTwilioWebhookAuthorized,
  parseTwilioParams,
  resolveWebhookBaseUrl,
  toE164,
  twilioIdentity,
} from '@/lib/twilio';
import { isUuid } from '@/lib/utils';
import { notifyRepAboutIncomingCall } from '@/lib/incoming-notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const { VoiceResponse } = twilio.twiml;
type VR = InstanceType<typeof VoiceResponse>;

function xml(vr: VR) {
  return new NextResponse(vr.toString(), { headers: { 'Content-Type': 'text/xml' } });
}

function say(text: string) {
  const vr = new VoiceResponse();
  vr.say(text);
  return xml(vr);
}

/**
 * POST /api/webhooks/twilio/voice
 * Voice URL for both the TwiML App and the Twilio phone number. Returns TwiML for:
 *   1. Outbound browser calls placed with `@twilio/voice-sdk` `device.connect(...)`
 *      → verifies `call_log_id` & rep ownership in Supabase, then <Dial>s the candidate from
 *        TWILIO_FROM_NUMBER with dual-channel recording (unless TWILIO_AUTO_RECORD=false).
 *   2. Inbound PSTN calls to TWILIO_FROM_NUMBER
 *      → logged in `incoming_calls`, then forwarded to TWILIO_INBOUND_FORWARD_NUMBER if set,
 *        else plays a callback notice.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const p = parseTwilioParams(rawBody);
  if (!isTwilioWebhookAuthorized(req.headers, req.nextUrl, p)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const from = p.From ?? p.Caller ?? '';
  const isBrowser = from.startsWith('client:');
  const baseUrl = resolveWebhookBaseUrl(req.headers, req.nextUrl.origin);

  // Inbound PSTN call to our Twilio number
  if (!isBrowser) {
    const forwardTo = process.env.TWILIO_INBOUND_FORWARD_NUMBER?.trim();
    const ownNumber = process.env.TWILIO_FROM_NUMBER?.trim();
    let forwardE164: string | null = null;
    if (forwardTo) {
      try {
        forwardE164 = toE164(forwardTo);
      } catch {
        console.warn('[twilio-voice] invalid TWILIO_INBOUND_FORWARD_NUMBER');
      }
    }

    // Log the incoming call for the admin "Incoming" page. Never block the call on this.
    const incomingId = await logIncomingCall(p, forwardE164);

    if (forwardE164) {
      const vr = new VoiceResponse();
      // Caller ID shown on your phone: our Twilio number (always allowed).
      const dial = vr.dial({ timeout: 30, ...(ownNumber ? { callerId: toE164(ownNumber) } : {}) });
      dial.number(
        incomingId
          ? {
              statusCallback: `${baseUrl}/api/webhooks/twilio/incoming?incoming_call_id=${encodeURIComponent(incomingId)}`,
              statusCallbackEvent: ['ringing', 'answered', 'completed'],
              statusCallbackMethod: 'POST',
            }
          : {},
        forwardE164,
      );
      // Reached only if the forwarded leg was not answered (or after it hangs up).
      vr.say('Sorry, nobody is available right now. A representative will call you back shortly.');
      return xml(vr);
    }

    if (incomingId) {
      const db = createAdminClient();
      await db
        .from('incoming_calls')
        .update({ status: 'missed', ended_at: new Date().toISOString() })
        .eq('id', incomingId);
      // No forwarding number: every call is missed, so email the lead's rep.
      after(() => notifyRepAboutIncomingCall(db, incomingId).catch(() => null));
    }
    return say(
      'Thank you for calling back. All of our representatives are currently assisting other candidates. A representative will reach back out to you shortly.',
    );
  }

  const callLogId = isUuid(p.call_log_id) ? p.call_log_id : null;
  const candidateId = isUuid(p.candidate_id) ? p.candidate_id : null;
  const salesRepId = isUuid(p.sales_rep_id) ? p.sales_rep_id : null;
  const fromNumber = process.env.TWILIO_FROM_NUMBER?.trim();
  if (!callLogId || !fromNumber) {
    return say('Unable to place outbound call. Call reference is missing.');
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
    // The access token's identity is bound to the rep, so the browser can't dial on another rep's log.
    from !== `client:${twilioIdentity(log.sales_rep_id)}` ||
    (candidateId && log.candidate_id !== candidateId) ||
    (salesRepId && log.sales_rep_id !== salesRepId)
  ) {
    console.warn('[twilio-voice] rejected call_log mismatch', { callLogId, candidateId, salesRepId });
    return say('Call authorization failed.');
  }

  const { data: candidate } = await db.from('candidates').select('*').eq('id', log.candidate_id).maybeSingle();
  if (!candidate || (candidate as { do_not_call?: boolean }).do_not_call) {
    return say('This candidate cannot be dialed.');
  }

  let toPhone: string;
  try {
    toPhone = toE164((candidate as { phone_number: string }).phone_number);
  } catch {
    return say('Candidate phone number is invalid.');
  }

  const autoRecord = process.env.TWILIO_AUTO_RECORD !== 'false';
  const logPatch: Record<string, unknown> = {};
  if (p.CallSid && !log.telnyx_call_session_id) logPatch.telnyx_call_session_id = p.CallSid;
  if (autoRecord) logPatch.recording_requested_at = new Date().toISOString();
  if (Object.keys(logPatch).length > 0) {
    await db.from('call_logs').update(logPatch).eq('id', log.id);
  }

  const logParam = encodeURIComponent(log.id);
  const vr = new VoiceResponse();
  const dial = vr.dial({
    answerOnBridge: true,
    callerId: toE164(fromNumber),
    ...(autoRecord
      ? {
          record: 'record-from-answer-dual',
          recordingStatusCallback: `${baseUrl}/api/webhooks/twilio/recording?call_log_id=${logParam}`,
          recordingStatusCallbackEvent: ['completed'],
          recordingStatusCallbackMethod: 'POST',
        }
      : {}),
  });
  dial.number(
    {
      statusCallback: `${baseUrl}/api/webhooks/twilio/status?call_log_id=${logParam}`,
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
      statusCallbackMethod: 'POST',
    },
    toPhone,
  );
  return xml(vr);
}

async function logIncomingCall(p: Record<string, string>, forwardedTo: string | null): Promise<string | null> {
  try {
    const callId = p.CallSid || null;
    const row = {
      call_id: callId,
      from_number: p.From || p.Caller || null,
      to_number: p.To || p.Called || null,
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
    console.error('[twilio-voice] could not log incoming call', err);
    return null;
  }
}
