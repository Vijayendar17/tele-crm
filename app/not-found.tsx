import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="glass max-w-sm p-8 text-center">
        <p className="font-mono text-5xl font-semibold text-white glow-text">404</p>
        <p className="mt-3 text-sm text-slate-400">This page drifted out of range.</p>
        <Link href="/" className="mt-6 inline-block text-sm text-neon-cyan hover:underline">
          Back to workspace
        </Link>
      </div>
    </main>
  );
}
