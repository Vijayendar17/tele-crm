import 'server-only';
import { escapeHtml } from './email';

// ─────────────────────────────────────────────────────────────────────────────
// EDIT THIS: the company intro reps send to a lead after a call.
// {{lead}} = lead's first name, {{rep}} = rep's name, {{company}} = COMPANY_NAME.
// ─────────────────────────────────────────────────────────────────────────────
const INTRO_SUBJECT = 'Great speaking with you, {{lead}} — about {{company}}';
const INTRO_BODY = `Hi {{lead}},

Thank you for taking the time to speak with me today.

{{company}} helps candidates like you find the right job opportunities in the US. We work with you on your profile, connect you with employers that match your skills and visa status, and support you through every step of the process.

If you have any questions, just reply to this email and I'll get back to you.

Best regards,
{{rep}}
{{company}}`;

function fill(t: string, vars: Record<string, string>) {
  return t.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '');
}

function toHtml(text: string) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1f2937">${escapeHtml(text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('')}</div>`;
}

export function companyName() {
  return process.env.COMPANY_NAME?.trim() || 'Syncra';
}

export function introEmail(leadName: string, repName: string) {
  const vars = { lead: leadName.trim().split(/\s+/)[0] || 'there', rep: repName, company: companyName() };
  const text = fill(INTRO_BODY, vars);
  return { subject: fill(INTRO_SUBJECT, vars), text, html: toHtml(text) };
}

export function incomingCallRepEmail(opts: {
  repName: string;
  leadName: string;
  callerNumber: string;
  receivedAt: string;
  status: string;
  appUrl: string | null;
}) {
  const subject = `${opts.status === 'missed' ? 'Missed call' : 'Incoming call'} from ${opts.leadName} — please call back`;
  const text = `Hi ${opts.repName},

Your lead ${opts.leadName} (${opts.callerNumber}) called our number on ${opts.receivedAt}.
Call status: ${opts.status}.

Please call them back from the dialer as soon as possible.${opts.appUrl ? `\n\nOpen the dialer: ${opts.appUrl}/dialer` : ''}

— ${companyName()} CRM`;
  return { subject, text, html: toHtml(text) };
}
