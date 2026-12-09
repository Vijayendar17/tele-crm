import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * POST /api/admin/users  { email, full_name, password, role? }
 * Creates a confirmed Supabase Auth user. Role is written to app_metadata
 * (service-role only) and mirrored into `profiles` by the DB trigger.
 */
export async function POST(req: NextRequest) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? '').trim().toLowerCase();
  const fullName = String(body?.full_name ?? '').trim().slice(0, 120);
  const password = String(body?.password ?? '');
  const role = body?.role === 'admin' ? 'admin' : 'sales';

  if (!EMAIL_RE.test(email)) return jsonError('Valid email is required');
  if (!fullName) return jsonError('Full name is required');
  if (password.length < 8) return jsonError('Password must be at least 8 characters');

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
    app_metadata: { role },
  });
  if (error || !data.user) {
    return jsonError(error?.message ?? 'Could not create user', error?.status === 422 ? 409 : 400);
  }

  // Trigger inserts the profile; upsert guarantees name/role even if the trigger is missing.
  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .upsert({ id: data.user.id, email, full_name: fullName, role, is_active: true }, { onConflict: 'id' })
    .select('*')
    .single();
  if (profileError) {
    await admin.auth.admin.deleteUser(data.user.id);
    return jsonError('Profile creation failed', 500);
  }

  return NextResponse.json({ profile }, { status: 201 });
}
