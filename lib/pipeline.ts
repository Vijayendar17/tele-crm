import type { SupabaseClient } from '@supabase/supabase-js';

export interface PipelineLead {
  id: string;
  full_name: string;
  phone_number: string;
  email?: string | null;
  status: string;
  assigned_to: string | null;
  follow_up_at: string | null;
  do_not_call: boolean;
  last_called_at: string | null;
}

const PAGE = 1000;
const MAX = 10000;

/**
 * Loads leads for the pipeline board. RLS decides what is visible: admins get
 * every lead, sales reps only the leads assigned to them.
 */
export async function loadPipelineLeads(supabase: SupabaseClient, opts: { includeEmail?: boolean } = {}) {
  const cols = `id, full_name, phone_number, ${opts.includeEmail === false ? '' : 'email, '}status, assigned_to, follow_up_at, do_not_call, last_called_at`;
  const rows: PipelineLead[] = [];
  for (let from = 0; from < MAX; from += PAGE) {
    const { data, error } = await supabase
      .from('candidates')
      .select(cols)
      .order('updated_at', { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) {
      console.error('[pipeline]', error);
      return { rows, failed: true };
    }
    rows.push(...((data ?? []) as unknown as PipelineLead[]));
    if (!data || data.length < PAGE) break;
  }
  return { rows, failed: false };
}
