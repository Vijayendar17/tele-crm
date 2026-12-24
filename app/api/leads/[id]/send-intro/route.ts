import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { EMAIL_RE, isEmailConfigured, sendEmail } from '@/lib/email';
import {
  DEFAULT_DESIGN,
  DEFAULT_PLAIN,
  cleanDesign,
  cleanPlain,
  designedEmail,
  plainEmail,
  type DesignDraft,
  type EmailKind,
  type PlainDraft,
} from '@/lib/email-templates';
import { loadRepTemplates } from '@/lib/email-template-store';
import { LOGO_PNG_BASE64 } from '@/lib/email-logo';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/leads/:id/send-intro   body (optional): { kind, draft, preview }
 * kind 'plain' (default) or 'design'. Without a draft, the rep's saved wording is
 * used, else the standard one. preview: true returns the email without sending.
 * Sales reps may only email leads assigned to them; replies go to the rep.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole(['sales', 'admin']);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');

  const db = createAdminClient();
  const { data: lead } = await db
    .from('candidates')
    .select('id, full_name, email, assigned_to, do_not_call')
    .eq('id', id)
    .maybeSingle();
  if (!lead) return jsonError('Lead not found', 404);
  if (auth.profile.role === 'sales' && lead.assigned_to !== auth.user.id) {
    return jsonError('This lead is not assigned to you', 403);
  }

  const body = await req.json().catch(() => null);
  const kind: EmailKind = body?.kind === 'design' ? 'design' : 'plain';
  const repName = auth.profile.full_name || auth.profile.email;
  const edited = body?.draft === undefined ? null : (kind === 'plain' ? cleanPlain : cleanDesign)(body.draft);
  if (body?.draft !== undefined && !edited) return jsonError('Fill in every field');
  const saved = edited ? null : await loadRepTemplates(db, auth.user.id);
  const mail =
    kind === 'plain'
      ? plainEmail((edited as PlainDraft | null) ?? saved?.plain ?? DEFAULT_PLAIN, lead.full_name, repName)
      : designedEmail((edited as DesignDraft | null) ?? saved?.design ?? DEFAULT_DESIGN, lead.full_name, repName);

  if (body?.preview === true) {
    // The browser cannot resolve the inline attachment, so show the logo as a data URL.
    const html = mail.html.replace('cid:syncra-logo', `data:image/png;base64,${LOGO_PNG_BASE64}`);
    return NextResponse.json({ subject: mail.subject, html });
  }

  if (!isEmailConfigured()) return jsonError('Email is not set up yet. Ask your admin to configure SMTP.', 503);
  if (lead.do_not_call) return jsonError('This lead is marked Do Not Call');
  const to = (lead.email ?? '').trim();
  if (!EMAIL_RE.test(to)) return jsonError('This lead has no valid email address');

  try {
    await sendEmail({ to, ...mail, replyTo: auth.profile.email });
  } catch (err) {
    console.error('[send-intro] SMTP error', err);
    return jsonError('Could not send the email. Check the SMTP settings.', 502);
  }
  // Never echo the address back: sales reps must not see it.
  return NextResponse.json({ sent: true, ...(auth.profile.role === 'admin' ? { to } : {}) });
}

/**
 * GET /api/leads/:id/send-intro
 * The wording the editor starts from. Never includes the lead's email address.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole(['sales', 'admin']);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');
  const db = createAdminClient();
  const { data: lead } = await db.from('candidates').select('assigned_to').eq('id', id).maybeSingle();
  if (!lead) return jsonError('Lead not found', 404);
  if (auth.profile.role === 'sales' && lead.assigned_to !== auth.user.id) {
    return jsonError('This lead is not assigned to you', 403);
  }
  const saved = await loadRepTemplates(db, auth.user.id);
  return NextResponse.json({
    plain: saved.plain ?? DEFAULT_PLAIN,
    design: saved.design ?? DEFAULT_DESIGN,
    saved: { plain: Boolean(saved.plain), design: Boolean(saved.design) },
    canSave: saved.available,
  });
}
