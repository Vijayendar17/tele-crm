import { requirePageRole } from '@/lib/auth';
import { DialerWorkspace } from '@/components/dialer/DialerWorkspace';

export const metadata = { title: 'My Leads' };

export default async function SalesLeadsPage() {
  const { profile } = await requirePageRole('sales');
  return <DialerWorkspace repName={profile.full_name ?? profile.email} mode="leads" />;
}
