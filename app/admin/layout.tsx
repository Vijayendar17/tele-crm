import { requirePageRole } from '@/lib/auth';
import { AppShell } from '@/components/shell/AppShell';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Defense in depth: middleware already gates /admin, but verify again server-side.
  const { profile } = await requirePageRole('admin');
  return <AppShell profile={profile}>{children}</AppShell>;
}
