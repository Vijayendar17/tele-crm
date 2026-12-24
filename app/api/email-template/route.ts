import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { cleanDesign, cleanPlain } from '@/lib/email-templates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * PUT /api/email-template
 * Saves the signed-in user's own wording: { kind: 'plain' | 'design', draft }.
 * draft: null goes back to the standard wording.
 */
export async function PUT(req: NextRequest) {
  const auth = await requireApiRole(['sales', 'admin']);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  const kind = body?.kind;
  if (kind !== 'plain' && kind !== 'design') return jsonError('Invalid request');
  const draft = body.draft === null ? null : (kind === 'plain' ? cleanPlain : cleanDesign)(body.draft);
  if (body.draft !== null && !draft) return jsonError('Fill in every field');

  const { error } = await createAdminClient()
    .from('email_templates')
    .upsert({ rep_id: auth.user.id, [kind]: draft, updated_at: new Date().toISOString() });
  if (error) {
    console.error('[email-template] save failed', error.message);
    return jsonError('Could not save. Ask your admin to run supabase/email_templates.sql.', 500);
  }
  return NextResponse.json({ saved: true });
}
