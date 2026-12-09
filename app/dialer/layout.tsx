import { requirePageRole } from '@/lib/auth';
import { AppShell } from '@/components/shell/AppShell';
import { SoftphoneProvider } from '@/components/dialer/SoftphoneProvider';
import { Softphone } from '@/components/dialer/Softphone';

export const dynamic = 'force-dynamic';

export default async function DialerLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requirePageRole('sales');
  return (
    <SoftphoneProvider userId={profile.id}>
      <AppShell profile={profile}>{children}</AppShell>
      <Softphone />
    </SoftphoneProvider>
  );
}
