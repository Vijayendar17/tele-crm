import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { EMAIL_RE, isEmailConfigured, sendEmail } from '@/lib/email';
import { introEmail } from '@/lib/email-templates';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/leads/:id/send-intro
 * Sends the fixed company intro email to a lead. Sales reps may only email
 * leads assigned to them; replies go to the rep's own email address.
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
  const mail = introEmail(lead.full_name, repName);
  try {
    await sendEmail({ to, ...mail, replyTo: auth.profile.email });
  } catch (err) {
    console.error('[send-intro] SMTP error', err);
    return jsonError('Could not send the email. Check the SMTP settings.', 502);
  }
  return NextResponse.json({ sent: true, to });
}
