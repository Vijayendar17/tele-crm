-- Adds the callback time and Do Not Call columns. Safe to run more than once.
alter table public.candidates add column if not exists follow_up_at timestamptz;
alter table public.candidates add column if not exists do_not_call boolean not null default false;

create index if not exists candidates_follow_up_idx
  on public.candidates (assigned_to, follow_up_at) where follow_up_at is not null;

-- Make the API pick up the new columns right away.
notify pgrst, 'reload schema';
