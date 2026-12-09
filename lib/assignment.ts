import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

export type AssignmentMode = 'round_robin' | 'rep' | 'none';

export interface ActiveRep {
  id: string;
  full_name: string | null;
  load: number;
}

/** Active sales reps ordered by current open-lead load (lightest first). */
export async function getActiveRepsByLoad(db: SupabaseClient): Promise<ActiveRep[]> {
  const { data: reps, error } = await db
    .from('profiles')
    .select('id, full_name')
    .eq('role', 'sales')
    .eq('is_active', true)
    .order('full_name');
  if (error) throw error;

  const loads = await Promise.all(
    (reps ?? []).map(async (r) => {
      const { count } = await db
        .from('candidates')
        .select('id', { count: 'exact', head: true })
        .eq('assigned_to', r.id)
        .not('status', 'in', '("Closed","Not Interested")');
      return { ...r, load: count ?? 0 };
    }),
  );
  return loads.sort((a, b) => a.load - b.load || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
}

/**
 * Produces an assigned_to value per item.
 * Round-robin starts with the least-loaded rep so distribution stays balanced
 * across repeated uploads.
 */
export async function planAssignments(
  db: SupabaseClient,
  count: number,
  mode: AssignmentMode,
  repId?: string | null,
): Promise<{ assignees: (string | null)[]; error?: string }> {
  if (mode === 'none') return { assignees: Array(count).fill(null) };

  if (mode === 'rep') {
    if (!repId) return { assignees: [], error: 'rep_id is required' };
    const { data: rep } = await db
      .from('profiles')
      .select('id')
      .eq('id', repId)
      .eq('role', 'sales')
      .eq('is_active', true)
      .maybeSingle();
    if (!rep) return { assignees: [], error: 'Sales rep not found or inactive' };
    return { assignees: Array(count).fill(repId) };
  }

  const reps = await getActiveRepsByLoad(db);
  if (reps.length === 0) return { assignees: [], error: 'No active sales reps for round-robin' };
  return { assignees: Array.from({ length: count }, (_, i) => reps[i % reps.length]!.id) };
}
