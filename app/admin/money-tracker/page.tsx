import { requirePageRole } from '@/lib/auth';
import { listFinanceEntries } from '@/lib/money-tracker';
import { MoneyTracker } from '@/components/admin/MoneyTracker';

export const metadata = { title: 'Money Tracker' };

export default async function MoneyTrackerPage() {
  const { supabase } = await requirePageRole('admin');

  const [entries, repsRes, candsRes] = await Promise.all([
    listFinanceEntries(),
    supabase.from('profiles').select('id, full_name, email').eq('role', 'sales').order('full_name'),
    supabase.from('candidates').select('id, full_name').order('created_at', { ascending: false }).limit(300),
  ]);

  const reps = (repsRes.data ?? []).map((r) => ({
    id: r.id,
    label: r.full_name ?? r.email,
  }));

  const candidates = (candsRes.data ?? []).map((c) => ({
    id: c.id,
    label: c.full_name,
  }));

  return <MoneyTracker initialEntries={entries} reps={reps} candidates={candidates} />;
}
