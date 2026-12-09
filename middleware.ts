import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { SUPABASE_URL, SUPABASE_PUBLIC_KEY } from '@/lib/supabase/env';

/**
 * Refreshes the Supabase session cookie on every request and enforces
 * role-based routing:
 *   /admin/**  → admin only
 *   /dialer/** → sales only
 *   /, /login  → redirect signed-in users to their home
 * API routes perform their own authorization and are never redirected.
 */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    SUPABASE_URL,
    SUPABASE_PUBLIC_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // IMPORTANT: getUser() validates the JWT with Supabase Auth (never trust getSession() here).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  if (path.startsWith('/api')) return response;

  const redirectTo = (pathname: string, params?: Record<string, string>) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = '';
    if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = NextResponse.redirect(url);
    // carry refreshed auth cookies across the redirect
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  const isAdminRoute = path === '/admin' || path.startsWith('/admin/');
  const isDialerRoute = path === '/dialer' || path.startsWith('/dialer/');
  const isProtected = isAdminRoute || isDialerRoute;

  if (!user) {
    if (isProtected) return redirectTo('/login', { next: path });
    if (path === '/') return redirectTo('/login');
    return response;
  }

  if (isProtected || path === '/' || path === '/login') {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, is_active')
      .eq('id', user.id)
      .single();

    if (!profile || !profile.is_active) {
      if (path === '/login') return response;
      return redirectTo('/login', { error: 'inactive' });
    }

    const home = profile.role === 'admin' ? '/admin' : '/dialer';
    if (path === '/' || path === '/login') return redirectTo(home);
    if (isAdminRoute && profile.role !== 'admin') return redirectTo(home);
    if (isDialerRoute && profile.role !== 'sales') return redirectTo(home);
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and provider webhooks (/api/webhooks/**).
    '/((?!_next/static|_next/image|favicon.ico|api/webhooks|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
