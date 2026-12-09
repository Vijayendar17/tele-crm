import { redirect } from 'next/navigation';
import { getSessionProfile } from '@/lib/auth';

export default async function Home() {
  const { user, profile } = await getSessionProfile();
  if (!user || !profile?.is_active) redirect('/login');
  redirect(profile.role === 'admin' ? '/admin' : '/dialer');
}
