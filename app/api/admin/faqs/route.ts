import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { parseFaq } from '@/lib/faqs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/admin/faqs — add a question (Admin only) */
export async function POST(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const faq = parseFaq(await req.json().catch(() => null));
  if (!faq) return jsonError('Enter a question');

  const { error } = await createAdminClient().from('lead_faqs').insert(faq);
  if (error) {
    console.error('[faqs:create]', error.message);
    return jsonError('Could not save. Make sure supabase/lead_faqs.sql has been run.', 500);
  }
  return NextResponse.json({ saved: true }, { status: 201 });
}
