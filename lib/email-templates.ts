import 'server-only';
import { escapeHtml } from './email';

// ─────────────────────────────────────────────────────────────────────────────
// EDIT THIS: the default email reps send to a lead. It is kept plain and personal
// so mail apps are less likely to file it under Promotions.
// {{lead}} = lead's first name, {{rep}} = rep's name, {{company}} = COMPANY_NAME.
// ─────────────────────────────────────────────────────────────────────────────
const INTRO_SUBJECT = 'Your job search, {{lead}}';
const INTRO_BODY = `Hi {{lead}},

I'm reaching out from {{company}} Talent Solutions. We help US tech professionals with job applications and interview coaching, with a real recruiter handling your search.

Would you like a free profile review? Just reply to this email.

Thanks,
{{rep}}
{{company}} Talent Solutions`;

function fill(t: string, vars: Record<string, string>) {
  return t.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '');
}

// Simple formatting reps can type: **bold**, *italic*, "- " bullets, [text](https://…).
const LINKS = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s()]+)\)|(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)*])/g;

function emphasis(t: string) {
  return t.replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '<strong>$1</strong>').replace(/\*(\S(?:.*?\S)?)\*/g, '<em>$1</em>');
}

/** One line of rep text as safe HTML. Everything is escaped; only the formatting above becomes tags. */
function inline(raw: string, linkColor = '#2563eb') {
  const links: string[] = [];
  const held = raw.replace(/\u0000/g, '').replace(LINKS, (_m, label?: string, href?: string, bare?: string) => {
    const url = escapeHtml(href ?? bare ?? '');
    links.push(`<a href="${url}" style="color:${linkColor}">${label ? emphasis(escapeHtml(label)) : url}</a>`);
    return `\u0000${links.length - 1}\u0000`;
  });
  return emphasis(escapeHtml(held)).replace(/\u0000(\d+)\u0000/g, (_m, i: string) => links[Number(i)]);
}

function toHtml(text: string) {
  const out: string[] = [];
  for (const block of text.replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    let lines: string[] = [];
    let items: string[] = [];
    const flush = () => {
      if (lines.length) out.push(`<p style="margin:0 0 14px">${lines.join('<br>')}</p>`);
      if (items.length) out.push(`<ul style="margin:0 0 14px;padding-left:22px">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`);
      lines = [];
      items = [];
    };
    for (const line of block.split('\n')) {
      const bullet = line.match(/^\s*[-•]\s+(.*)$/);
      if (bullet ? lines.length : items.length) flush();
      if (bullet) items.push(inline(bullet[1]));
      else lines.push(inline(line));
    }
    flush();
  }
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1f2937">${out.join('')}</div>`;
}

/** The same text for mail apps that do not show HTML. Links are left untouched. */
function toText(text: string) {
  const links: string[] = [];
  return text
    .replace(/\u0000/g, '')
    .replace(LINKS, (_m, label?: string, href?: string, bare?: string) => {
      links.push(label ? `${label} (${href})` : (bare ?? ''));
      return `\u0000${links.length - 1}\u0000`;
    })
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '$1')
    .replace(/\*(\S(?:.*?\S)?)\*/g, '$1')
    .replace(/\u0000(\d+)\u0000/g, (_m, i: string) => links[Number(i)]);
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

/** The designed company email. The headline, intro and button wording are editable. */
function brandedHtml(d: DesignDraft, rep: string, company: string) {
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
  <h1 style="${F}margin:0;font-size:30px;line-height:1.2;color:${BRAND.text};font-weight:normal">${escapeHtml(d.headline)}</h1>
  <h1 style="${F}margin:0 0 14px;font-size:30px;line-height:1.2;color:${BRAND.accent};font-weight:normal">${escapeHtml(d.highlight)}</h1>
  <p style="${F}margin:0 0 22px;font-size:14px;line-height:1.6;color:#c3ccd5">${d.intro.split('\n').map((l) => inline(l, BRAND.accent)).join('<br>')}</p>
  ${cta(escapeHtml(d.button), SITE_URL)}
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

export type EmailKind = 'plain' | 'design';
export type PlainDraft = { subject: string; body: string };
export type DesignDraft = { subject: string; headline: string; highlight: string; intro: string; button: string };

export const DEFAULT_PLAIN: PlainDraft = { subject: INTRO_SUBJECT, body: INTRO_BODY };
export const DEFAULT_DESIGN: DesignDraft = {
  subject: 'Stop applying into the void, {{lead}}',
  headline: 'We apply. We coach.',
  highlight: 'You walk in prepared.',
  intro: 'Hi {{lead}}, a real recruiter runs your job search, from the first application to the final round. You just show up ready.',
  button: 'Get my free profile review',
};

/** Validates wording sent by the browser or read from the database. Null if a field is missing. */
function clean<T extends Record<string, string>>(input: unknown, shape: T): T | null {
  if (!input || typeof input !== 'object') return null;
  const out: Record<string, string> = {};
  for (const key of Object.keys(shape)) {
    const value = (input as Record<string, unknown>)[key];
    const max = key === 'body' || key === 'intro' ? 10000 : 200;
    if (typeof value !== 'string' || !value.trim()) return null;
    out[key] = value.trim().slice(0, max);
  }
  return out as T;
}

export const cleanPlain = (input: unknown) => clean<PlainDraft>(input, DEFAULT_PLAIN);
export const cleanDesign = (input: unknown) => clean<DesignDraft>(input, DEFAULT_DESIGN);

function varsFor(leadName: string, repName: string) {
  return { lead: firstName(leadName), rep: repName, company: companyName() };
}

/** Plain, personal-looking email. {{lead}}, {{rep}} and {{company}} are filled in here. */
export function plainEmail(draft: PlainDraft, leadName: string, repName: string) {
  const vars = varsFor(leadName, repName);
  const body = fill(draft.body, vars);
  return { subject: fill(draft.subject, vars), text: toText(body), html: toHtml(body) };
}

/** Designed email, with a plain-text fallback. */
export function designedEmail(draft: DesignDraft, leadName: string, repName: string) {
  const vars = varsFor(leadName, repName);
  const d = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, fill(v, vars)])) as DesignDraft;
  const text = `${d.headline} ${d.highlight}

${toText(d.intro)}

Reply "REVIEW" to this email, or chat with a recruiter on WhatsApp: ${WHATSAPP}
${SITE_URL}

${repName}
${vars.company} Talent Solutions`;
  return { subject: d.subject, text, html: brandedHtml(d, repName, vars.company) };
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
