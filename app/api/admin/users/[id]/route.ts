import { NextResponse, type NextRequest } from 'next/server';
import { requireApiRole, jsonError } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * PATCH /api/admin/users/:id  { full_name?, email?, is_active?, password? }
 * Deactivation also bans the auth user so existing sessions can't refresh.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole('admin');
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!isUuid(id)) return jsonError('Invalid id');

  const body = await req.json().catch(() => null);
  if (!body) return jsonError('Invalid body');

  if (id === auth.user.id && body.is_active === false) {
    return jsonError('You cannot deactivate your own account');
  }

  const admin = createAdminClient();
  const profileUpdate: Record<string, unknown> = {};
  const authUpdate: Record<string, unknown> = {};

  if (typeof body.full_name === 'string' && body.full_name.trim()) {
    profileUpdate.full_name = body.full_name.trim().slice(0, 120);
    authUpdate.user_metadata = { full_name: profileUpdate.full_name };
  }
  if (typeof body.email === 'string' && body.email.trim()) {
    const email = body.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return jsonError('Invalid email address');
    }
    const { data: taken } = await admin.from('profiles').select('id').eq('email', email).neq('id', id).maybeSingle();
    if (taken) return jsonError('Another account already uses this email');
    profileUpdate.email = email;
    authUpdate.email = email;
    authUpdate.email_confirm = true; // admin-set: no confirmation mail needed
  }
  if (typeof body.is_active === 'boolean') {
    profileUpdate.is_active = body.is_active;
    authUpdate.ban_duration = body.is_active ? 'none' : '876000h';
  }
  if (typeof body.password === 'string') {
    // Stored lowercase without spaces: the login page normalizes the same way.
    body.password = body.password.replace(/\s+/g, '').toLowerCase();
    if (body.password.length < 8) return jsonError('Password must be at least 8 characters');
    authUpdate.password = body.password;
  }

  if (Object.keys(authUpdate).length) {
    const { error } = await admin.auth.admin.updateUserById(id, authUpdate);
    if (error) return jsonError(error.message, 400);
  }
  if (Object.keys(profileUpdate).length) {
    const { error } = await admin.from('profiles').update(profileUpdate).eq('id', id);
    if (error) return jsonError(error.message, 500);
  }

  const { data: profile } = await admin.from('profiles').select('*').eq('id', id).single();
  return NextResponse.json({ profile });
}
