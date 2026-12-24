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

const SITE_URL = 'https://syncratalentsolutions.com';
const WHATSAPP = '+91 94940 50885';

function firstName(leadName: string) {
  return leadName.trim().split(/\s+/)[0] || 'there';
}

const BRAND = { bg: '#0a0f14', card: '#11171e', line: '#1f2933', accent: '#5fcfa8', text: '#e6edf3', muted: '#8b98a5', pale: '#e3f6ee', ink: '#0f3d2e' };
const F = "font-family:Arial,Helvetica,sans-serif;";

function cta(label: string, href: string) {
  return `<a href="${href}" style="${F}display:inline-block;background:${BRAND.accent};color:#06251b;font-size:14px;font-weight:bold;text-decoration:none;padding:13px 28px;border-radius:8px">${label}</a>`;
}

function h2(t: string, sub?: string) {
  return `<h2 style="${F}margin:0 0 6px;font-size:18px;color:${BRAND.text};font-weight:normal;text-align:center">${t}</h2>${
    sub ? `<p style="${F}margin:0 0 18px;font-size:13px;color:${BRAND.muted};text-align:center">${sub}</p>` : ''
  }`;
}

/** Three equal boxes in one row (email-safe table). */
function trio(items: { title: string; sub: string }[], light: boolean) {
  const cell = items
    .map(
      (i) => `<td width="33%" valign="top" style="padding:0 4px"><div style="${F}background:${light ? BRAND.pale : BRAND.card};border:1px solid ${BRAND.line};border-radius:10px;padding:14px 10px;text-align:center">
<div style="font-size:13px;font-weight:bold;color:${light ? BRAND.ink : BRAND.text};margin-bottom:4px">${i.title}</div>
<div style="font-size:11px;line-height:1.5;color:${light ? '#35675a' : BRAND.muted}">${i.sub}</div></div></td>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px"><tr>${cell}</tr></table>`;
}

function compareRow(label: string, cells: boolean[]) {
  const mark = (ok: boolean) => `<td align="center" style="padding:10px 4px;border-top:1px solid ${BRAND.line};font-size:15px;color:${ok ? BRAND.accent : '#5b6672'}">${ok ? '✓' : '✕'}</td>`;
  return `<tr><td style="${F}padding:10px 4px;border-top:1px solid ${BRAND.line};font-size:12px;color:${BRAND.muted}">${label}</td>${cells.map(mark).join('')}</tr>`;
}

/** The default company email: designed, identical for every lead. */
function brandedHtml(first: string, rep: string, company: string) {
  const th = (t: string, hi = false) =>
    `<th style="${F}padding:8px 4px;font-size:11px;font-weight:normal;color:${hi ? BRAND.accent : BRAND.muted}">${t}</th>`;
  const report = [
    ['Data Engineer · Resume v3', 'Applied'],
    ['Analytics Engineer · Resume v2', 'Applied'],
    ['Cloud Engineer · Resume v3', 'Applied'],
    ['Mock interview: system design', 'Booked · Thu'],
  ]
    .map(
      ([a, b]) => `<tr><td style="${F}padding:8px 0;border-bottom:1px solid ${BRAND.line};font-size:12px;color:${BRAND.text}">${a}</td><td align="right" style="${F}padding:8px 0;border-bottom:1px solid ${BRAND.line};font-size:12px;color:${b.startsWith('Booked') ? '#e6b85c' : BRAND.accent}">${b}</td></tr>`,
    )
    .join('');

  return `<!doctype html><html><body style="margin:0;padding:0;background:#16191d">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">A real recruiter applies, coaches you, and reports every week.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#16191d"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.bg};border-radius:12px">
<tr><td align="center" style="padding:36px 28px 30px">
  <img src="cid:syncra-logo" alt="" width="48" height="32" style="display:inline-block;vertical-align:middle;border:0;margin-right:8px"><span style="${F}font-size:14px;color:${BRAND.text};vertical-align:middle">${escapeHtml(company)} Talent Solutions</span>
  <div style="height:14px"></div>
  <div style="${F}display:inline-block;border:1px solid ${BRAND.accent};color:${BRAND.accent};font-size:10px;letter-spacing:1.5px;padding:5px 14px;border-radius:99px;margin-bottom:18px">FOR US TECH PROFESSIONALS</div>
  <h1 style="${F}margin:0;font-size:30px;line-height:1.2;color:${BRAND.text};font-weight:normal">We apply. We coach.</h1>
  <h1 style="${F}margin:0 0 14px;font-size:30px;line-height:1.2;color:${BRAND.accent};font-weight:normal">You walk in prepared.</h1>
  <p style="${F}margin:0 0 22px;font-size:14px;line-height:1.6;color:#c3ccd5">Hi ${escapeHtml(first)}, a real recruiter runs your job search, from the first application to the final round. You just show up ready.</p>
  ${cta('Get my free profile review', SITE_URL)}
  <p style="${F}margin:14px 0 0;font-size:11px;color:${BRAND.muted}">Free · No commitment · Talk to a recruiter, not a bot</p>
</td></tr>
<tr><td style="padding:8px 24px 28px;background:#1b1e22">
  <div style="height:24px"></div>
  ${h2('Sound familiar?', "The job hunt shouldn't feel like a second job.")}
  ${trio(
    [
      { title: 'Hundreds of applications', sub: 'zero replies' },
      { title: 'OPT clock ticking', sub: 'while you wait' },
      { title: 'Interviews that end in', sub: '"we\'ll get back to you"' },
    ],
    false,
  )}
  ${h2('One team for your whole search', 'Recruiter judgment, not blind volume')}
  ${trio(
    [
      { title: 'We apply', sub: 'Roles picked for fit, submitted daily on working days' },
      { title: 'We coach', sub: 'Mock interviews and strategy with your named recruiter' },
      { title: 'We train', sub: 'Skill-gap coaching so you match what roles need' },
    ],
    true,
  )}
  ${h2('Why ' + escapeHtml(company) + '?', 'See how we compare')}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px">
    <tr><th></th>${th(escapeHtml(company), true)}${th('Staffing agency')}${th('Going solo')}</tr>
    ${compareRow('Works for you, not the employer', [true, false, true])}
    ${compareRow('Applies on your behalf', [true, false, false])}
    ${compareRow('Interview coaching', [true, false, false])}
    ${compareRow('Weekly report of every application', [true, false, false])}
    ${compareRow('Direct line to your recruiter', [true, false, false])}
  </table>
  ${h2('Nothing hidden. Ever.', 'Every week you get a report of every application and the resume version we used.')}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};border-radius:10px;margin-bottom:28px"><tr><td style="padding:14px 16px">
    <div style="${F}font-size:10px;letter-spacing:1px;color:${BRAND.muted};margin-bottom:6px">YOUR WEEKLY REPORT · EXAMPLE</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${report}</table>
  </td></tr></table>
</td></tr>
<tr><td align="center" style="padding:28px">
  <div style="${F}font-size:10px;letter-spacing:1.5px;color:${BRAND.accent};margin-bottom:8px">YOUR FIRST STEP IS FREE</div>
  <h2 style="${F}margin:0 0 8px;font-size:22px;color:${BRAND.text};font-weight:normal">Get your profile reviewed by a recruiter</h2>
  <p style="${F}margin:0 0 20px;font-size:13px;line-height:1.6;color:#c3ccd5">We'll look at your resume and LinkedIn against your target role and tell you exactly what's holding you back.</p>
  ${cta('Book my free consultation', SITE_URL)}
  <p style="${F}margin:14px 0 0;font-size:11px;color:${BRAND.muted}">Or chat with a recruiter on WhatsApp: ${WHATSAPP}</p>
</td></tr>
<tr><td style="padding:8px 28px 24px;${F}font-size:13px;line-height:1.6;color:#c3ccd5">
  <p style="margin:0 0 6px">Let ${escapeHtml(company)} take you to your next role.</p>
  <p style="margin:0 0 14px;color:${BRAND.text}">${escapeHtml(rep)}<br>${escapeHtml(company)} Talent Solutions</p>
  <p style="margin:0">P.S. If you're on OPT, every week counts. Reply "REVIEW" to this email and a recruiter will reach out within 24 hours.</p>
</td></tr>
<tr><td align="center" style="padding:18px 28px;border-top:1px solid ${BRAND.line};${F}font-size:10px;line-height:1.7;color:#6b7783">
  ${escapeHtml(company)} Talent Solutions · syncratalentsolutions.com<br>
  Plans don't guarantee interviews or employment. A written agreement comes before any payment.<br>
  Always verify invoices before transferring money.
</td></tr>
</table></td></tr></table></body></html>`;
}

const DEFAULT_SUBJECT = 'Stop applying into the void, {{lead}}';

/** The default email every lead gets: branded design. Also returns a plain-text fallback. */
export function introEmail(leadName: string, repName: string) {
  const company = companyName();
  const first = firstName(leadName);
  const vars = { lead: first, rep: repName, company };
  const text = `Hi ${first},

We apply. We coach. You walk in prepared.

A real recruiter runs your job search, from the first application to the final round. You just show up ready.

Reply "REVIEW" to this email, or chat with a recruiter on WhatsApp: ${WHATSAPP}
${SITE_URL}

${repName}
${company} Talent Solutions`;
  return { subject: fill(DEFAULT_SUBJECT, vars), text, html: brandedHtml(first, repName, company) };
}

/** Editable starting point for reps who want to change the wording (sent as a simple personal email). */
export function editableIntroDraft(leadName: string, repName: string) {
  const vars = { lead: firstName(leadName), rep: repName, company: companyName() };
  return { subject: fill(INTRO_SUBJECT, vars), body: fill(INTRO_BODY, vars) };
}

/** A rep-edited email: their own text in the simple personal layout. */
export function customEmail(subject: string, body: string) {
  return { subject, text: body, html: toHtml(body) };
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
