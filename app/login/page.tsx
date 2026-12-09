import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Radio } from 'lucide-react';
import { LoginForm } from '@/components/auth/LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden p-6">
      <div className="pointer-events-none absolute left-1/2 top-1/3 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon-cyan/10 blur-[120px]" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="relative mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-neon-cyan/10 ring-1 ring-neon-cyan/30">
            <span className="absolute inset-0 animate-pulse-ring rounded-2xl ring-1 ring-neon-cyan/40" />
            <Radio className="h-5 w-5 text-neon-cyan" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Syncra <span className="text-neon-cyan">CRM</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500">Outbound calling workspace</p>
        </div>
        <Suspense>
          <LoginForm />
        </Suspense>
        <p className="mt-6 text-center text-xs text-slate-600">Accounts are provisioned by your administrator.</p>
      </div>
    </main>
  );
}
