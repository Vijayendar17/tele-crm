import 'server-only';
import { LOGO_PNG_BASE64 } from './email-logo';
import nodemailer, { type Transporter } from 'nodemailer';

/**
 * Outgoing email over your own SMTP server.
 * Env: SMTP_HOST, SMTP_PORT (465 = SSL, 587 = STARTTLS), SMTP_USER, SMTP_PASS,
 *      SMTP_FROM (e.g. "Syncra Talent <hello@company.com>"), optional SMTP_REPLY_TO.
 */
export function isEmailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.SMTP_FROM);
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!isEmailConfigured()) {
    throw new Error('Email is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM.');
  }
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT ?? 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

export async function sendEmail(opts: { to: string; subject: string; text: string; html: string; replyTo?: string }) {
  await getTransporter().sendMail({
    from: process.env.SMTP_FROM,
    replyTo: opts.replyTo || process.env.SMTP_REPLY_TO || undefined,
    to: opts.to,
    subject: opts.subject,
    text: opts.text,
    html: opts.html,
    // Inline logo for templates that reference cid:syncra-logo (no hosting needed).
    attachments: opts.html.includes('cid:syncra-logo')
      ? [{ filename: 'logo.png', content: Buffer.from(LOGO_PNG_BASE64, 'base64'), cid: 'syncra-logo', contentDisposition: 'inline' as const }]
      : [],
  });
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
