import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { EMAIL_RE, isEmailConfigured, sendEmail } from '@/lib/email';
import { customEmail, editableIntroDraft, introEmail } from '@/lib/email-templates';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/leads/:id/send-intro
 * Sends the fixed company intro email to a lead. Sales reps may only email
 * leads assigned to them; replies go to the rep's own email address.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole(['sales', 'admin']);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');
  if (!isEmailConfigured()) return jsonError('Email is not set up yet. Ask your admin to configure SMTP.', 503);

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
  if (lead.do_not_call) return jsonError('This lead is marked Do Not Call');
  const to = (lead.email ?? '').trim();
  if (!EMAIL_RE.test(to)) return jsonError('This lead has no valid email address');

  const repName = auth.profile.full_name || auth.profile.email;
  // Default: the branded company email. A rep may instead send their own edited wording.
  const body = await req.json().catch(() => null);
  let mail = introEmail(lead.full_name, repName);
  if (body && (body.subject !== undefined || body.body !== undefined)) {
    const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 200) : '';
    const text = typeof body.body === 'string' ? body.body.trim().slice(0, 10000) : '';
    if (!subject || !text) return jsonError('Subject and message are required');
    mail = customEmail(subject, text);
  }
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
 * Returns the editable draft (subject + plain text) for the "edit before sending" option.
 * Never includes the lead's email address.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole(['sales', 'admin']);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');
  const db = createAdminClient();
  const { data: lead } = await db.from('candidates').select('full_name, assigned_to').eq('id', id).maybeSingle();
  if (!lead) return jsonError('Lead not found', 404);
  if (auth.profile.role === 'sales' && lead.assigned_to !== auth.user.id) {
    return jsonError('This lead is not assigned to you', 403);
  }
  return NextResponse.json(editableIntroDraft(lead.full_name, auth.profile.full_name || auth.profile.email));
}
