import { requirePageRole } from '@/lib/auth';
import { DialerWorkspace } from '@/components/dialer/DialerWorkspace';

export const metadata = { title: 'Dialer Queue' };

export default async function DialerPage() {
  const { profile } = await requirePageRole('sales');
  return <DialerWorkspace repName={profile.full_name ?? profile.email} mode="queue" />;
}
