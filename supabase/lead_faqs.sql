-- Questions leads often ask, written by admins and read by sales reps. Safe to run more than once.
create table if not exists public.lead_faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text not null default '',
  created_at timestamptz not null default now()
);

-- No policies: only the server (service role) reads and writes this table.
alter table public.lead_faqs enable row level security;

-- Make the API pick up the new table right away.
notify pgrst, 'reload schema';
