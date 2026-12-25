import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { parseFaq } from '@/lib/faqs';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/admin/faqs/:id — edit a question (Admin only) */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');
  const faq = parseFaq(await req.json().catch(() => null));
  if (!faq) return jsonError('Enter a question');

  const { error } = await createAdminClient().from('lead_faqs').update(faq).eq('id', id);
  if (error) {
    console.error('[faqs:update]', error.message);
    return jsonError('Could not save the question', 500);
  }
  return NextResponse.json({ saved: true });
}

/** DELETE /api/admin/faqs/:id — remove a question (Admin only) */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');

  const { error } = await createAdminClient().from('lead_faqs').delete().eq('id', id);
  if (error) {
    console.error('[faqs:delete]', error.message);
    return jsonError('Could not delete the question', 500);
  }
  return NextResponse.json({ deleted: true });
}
