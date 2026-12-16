-- Adds has_recording to get_my_call_logs so the dialer only shows a play button
-- on calls that actually have a recording. Safe to re-run.
-- Run in Supabase Dashboard → SQL Editor.

drop function if exists public.get_my_call_logs(uuid, int);
create or replace function public.get_my_call_logs(p_candidate_id uuid default null, p_limit int default 50)
returns table (
  id uuid,
  candidate_id uuid,
  duration_seconds int,
  call_status text,
  disposition text,
  notes text,
  created_at timestamptz,
  has_recording boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select l.id, l.candidate_id, l.duration_seconds, l.call_status, l.disposition, l.notes, l.created_at,
         l.recording_storage_path is not null as has_recording
  from public.call_logs l
  where l.sales_rep_id = auth.uid()
    and (p_candidate_id is null or l.candidate_id = p_candidate_id)
  order by l.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

revoke execute on function public.get_my_call_logs(uuid, int) from public, anon;
grant  execute on function public.get_my_call_logs(uuid, int) to authenticated;
