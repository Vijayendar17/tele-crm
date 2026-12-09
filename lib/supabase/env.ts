/**
 * Public Supabase config. Accepts either the legacy anon key
 * (NEXT_PUBLIC_SUPABASE_ANON_KEY) or the new publishable key
 * (NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, `sb_publishable_…`).
 * Static property access keeps Next.js build-time inlining working.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
export const SUPABASE_PUBLIC_KEY = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)!;
