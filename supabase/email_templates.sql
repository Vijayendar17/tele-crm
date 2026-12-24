-- Each sales rep's saved email wording. Safe to run more than once.
create table if not exists public.email_templates (
  rep_id uuid primary key references public.profiles (id) on delete cascade,
  plain jsonb,
  design jsonb,
  updated_at timestamptz not null default now()
);

-- No policies: only the server (service role) reads and writes this table.
alter table public.email_templates enable row level security;

-- Make the API pick up the new table right away.
notify pgrst, 'reload schema';
