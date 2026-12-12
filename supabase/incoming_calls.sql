-- ─── Incoming calls to the Twilio number ─────────────────────────────
-- Run this once in the Supabase SQL editor (it is also part of schema.sql).
create table if not exists public.incoming_calls (
  id                uuid primary key default gen_random_uuid(),
  call_id           text unique,
  from_number       text,
  to_number         text,
  forwarded_to      text,
  status            text not null default 'ringing',
  -- ringing | answered | completed | missed | busy | failed
  hangup_cause      text,
  duration_seconds  int check (duration_seconds is null or duration_seconds >= 0),
  answered_at       timestamptz,
  ended_at          timestamptz,
  created_at        timestamptz not null default now()
);

create index if not exists incoming_calls_created_idx on public.incoming_calls (created_at desc);
create index if not exists incoming_calls_from_idx    on public.incoming_calls (from_number);

alter table public.incoming_calls enable row level security;

-- Admins only. Webhooks write with the service-role key, which bypasses RLS.
drop policy if exists "incoming_calls_admin_select" on public.incoming_calls;
create policy "incoming_calls_admin_select" on public.incoming_calls
  for select to authenticated
  using (public.is_admin());

-- When the lead's rep was emailed about this call (missed-call alert or manual button).
alter table public.incoming_calls add column if not exists rep_notified_at timestamptz;
