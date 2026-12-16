'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get('error') === 'inactive' ? 'Your account is inactive. Contact your administrator.' : null,
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    // Strip every space (leading, trailing and inside) from both fields, e.g. from copy-paste.
    const cleanEmail = email.replace(/\s+/g, '').toLowerCase();
    const cleanPassword = password.replace(/\s+/g, '');
    setEmail(cleanEmail);
    setPassword(cleanPassword);
    if (!/^[^@]+@[^@]+\.[^@]+$/.test(cleanEmail) || !cleanPassword) {
      setError(!cleanPassword && cleanEmail ? 'Enter your password.' : 'Enter a valid email address.');
      setLoading(false);
      return;
    }
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password: cleanPassword });
    if (error) {
      setError(error.message === 'Invalid login credentials' ? 'Incorrect email or password.' : error.message);
      setLoading(false);
      return;
    }
    const next = params.get('next');
    // Middleware routes to /admin or /dialer and blocks cross-role access.
    router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
    router.refresh();
  }

  return (
    // noValidate: the browser's email check would block submit before spaces are stripped
    <form onSubmit={onSubmit} noValidate className="glass space-y-4 p-6">
      <div>
        <label htmlFor="email" className="label">
          Email
        </label>
        <div className="relative">
          <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="field pl-9"
            placeholder="you@company.com"
          />
        </div>
      </div>
      <div>
        <label htmlFor="password" className="label">
          Password
        </label>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="field pl-9 pr-10"
            placeholder="••••••••"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-500 transition hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan/40"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>
      {error && (
        <p className="rounded-lg border border-neon-rose/20 bg-neon-rose/5 px-3 py-2 text-xs text-neon-rose">{error}</p>
      )}
      <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
        Sign in
      </Button>
    </form>
  );
}
