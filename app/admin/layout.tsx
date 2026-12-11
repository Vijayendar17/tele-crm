import { AlertTriangle } from 'lucide-react';
import { requirePageRole } from '@/lib/auth';
import { getSignalWireHealth } from '@/lib/signalwire';
import { AppShell } from '@/components/shell/AppShell';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Defense in depth: middleware already gates /admin, but verify again server-side.
  const { profile } = await requirePageRole('admin');
  const health = await getSignalWireHealth();
  return (
    <AppShell profile={profile}>
      {!health.ok && (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-400"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{health.message}</span>
        </div>
      )}
      {children}
    </AppShell>
  );
}
