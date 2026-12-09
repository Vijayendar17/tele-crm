import 'server-only';
import { NextResponse } from 'next/server';
import { redirect } from 'next/navigation';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { createClient } from './supabase/server';
import type { Profile, Role } from './types';

export async function getSessionProfile(): Promise<{
  supabase: SupabaseClient;
  user: User | null;
  profile: Profile | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, profile: null };
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  return { supabase, user, profile: (profile as Profile) ?? null };
}

/** For Server Components / layouts: redirect unless the user has `role`. */
export async function requirePageRole(role: Role) {
  const ctx = await getSessionProfile();
  if (!ctx.user) redirect('/login');
  if (!ctx.profile || !ctx.profile.is_active) redirect('/login?error=inactive');
  if (ctx.profile.role !== role) redirect(ctx.profile.role === 'admin' ? '/admin' : '/dialer');
  return ctx as { supabase: SupabaseClient; user: User; profile: Profile };
}

type ApiAuthOk = { ok: true; supabase: SupabaseClient; user: User; profile: Profile };
type ApiAuthFail = { ok: false; response: NextResponse };

/** For Route Handlers: returns a JSON error response instead of redirecting. */
export async function requireApiRole(roles: Role | Role[]): Promise<ApiAuthOk | ApiAuthFail> {
  const allowed = Array.isArray(roles) ? roles : [roles];
  const { supabase, user, profile } = await getSessionProfile();
  if (!user) return { ok: false, response: jsonError('Unauthorized', 401) };
  if (!profile || !profile.is_active) return { ok: false, response: jsonError('Account inactive', 403) };
  if (!allowed.includes(profile.role)) return { ok: false, response: jsonError('Forbidden', 403) };
  return { ok: true, supabase, user, profile };
}

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status, headers: { 'Cache-Control': 'no-store' } });
}
