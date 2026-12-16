import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { EMAIL_RE, isEmailConfigured, sendEmail } from './email';
import { incomingCallRepEmail } from './email-templates';
import { formatUSPhone } from './phone';

export type NotifyResult =
  | { ok: true; to: string }
  | { ok: false; reason: string; status: number };

/**
 * Emails the assigned rep of the lead whose number made this incoming call.
 * `force` re-sends even if the rep was already notified (manual button).
 */
export async function notifyRepAboutIncomingCall(
  db: SupabaseClient,
  incomingId: string,
  { force = false }: { force?: boolean } = {},
): Promise<NotifyResult> {
  if (!isEmailConfigured()) return { ok: false, reason: 'Email is not set up (SMTP settings missing)', status: 503 };

  const { data: call } = await db
    .from('incoming_calls')
    .select('id, from_number, status, created_at, rep_notified_at')
    .eq('id', incomingId)
    .maybeSingle();
  if (!call) return { ok: false, reason: 'Incoming call not found', status: 404 };
  if (call.rep_notified_at && !force) return { ok: false, reason: 'Rep already notified', status: 409 };
  if (!call.from_number) return { ok: false, reason: 'Caller number unknown', status: 400 };

  const { data: lead } = await db
    .from('candidates')
    .select('full_name, assigned_to')
    .eq('phone_number', call.from_number)
    .maybeSingle();
  if (!lead) return { ok: false, reason: 'Caller is not a lead', status: 400 };
  if (!lead.assigned_to) return { ok: false, reason: 'Lead has no assigned rep', status: 400 };

  const { data: rep } = await db
    .from('profiles')
    .select('email, full_name, is_active')
    .eq('id', lead.assigned_to)
    .maybeSingle();
  if (!rep || !rep.is_active || !EMAIL_RE.test(rep.email ?? '')) {
    return { ok: false, reason: 'Assigned rep is inactive or has no email', status: 400 };
  }

  const tz = process.env.NEXT_PUBLIC_APP_TIMEZONE || 'America/New_York';
  const receivedAt = new Date(call.created_at).toLocaleString('en-US', {
    timeZone: tz,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const appUrl = (process.env.APP_URL || process.env.TWILIO_WEBHOOK_BASE_URL || '').replace(/\/+$/, '') || null;
  const mail = incomingCallRepEmail({
    repName: rep.full_name || rep.email,
    leadName: lead.full_name,
    callerNumber: formatUSPhone(call.from_number) || call.from_number,
    receivedAt,
    status: call.status,
    appUrl,
  });

  try {
    await sendEmail({ to: rep.email, ...mail });
  } catch (err) {
    console.error('[incoming-notify] SMTP error', err);
    return { ok: false, reason: 'Could not send the email. Check the SMTP settings.', status: 502 };
  }
  await db.from('incoming_calls').update({ rep_notified_at: new Date().toISOString() }).eq('id', incomingId);
  return { ok: true, to: rep.email };
}
