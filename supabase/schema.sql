-- ═══════════════════════════════════════════════════════════════════════════
--  Syncra CRM — Supabase schema, RLS & private storage
--  Run this whole file in Supabase Dashboard → SQL Editor (idempotent).
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ───────────────────────────────────────────────────────────────────────────
-- 1. PROFILES
-- ───────────────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null unique,
  full_name   text,
  role        text not null default 'sales' check (role in ('admin', 'sales')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create index if not exists profiles_role_active_idx on public.profiles (role, is_active);

-- Helper: is the current JWT user an active admin?
-- SECURITY DEFINER avoids RLS recursion when used inside policies.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active
  );
$$;

-- Helper: is the current JWT user an active sales rep?
create or replace function public.is_active_sales()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'sales' and is_active
  );
$$;

-- Auto-create a profile when an auth user is created.
-- Role is read ONLY from app_metadata (settable exclusively with the service-role
-- key), never from user_metadata, so a public sign-up can never self-assign admin.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    case when new.raw_app_meta_data ->> 'role' = 'admin' then 'admin' else 'sales' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_self" on public.profiles;
create policy "profiles_select_self" on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists "profiles_admin_select_all" on public.profiles;
create policy "profiles_admin_select_all" on public.profiles
  for select to authenticated
  using (public.is_admin());

-- Only admins may modify profiles (prevents self-escalation of `role`).
drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update" on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ───────────────────────────────────────────────────────────────────────────
-- 2. CANDIDATES
-- ───────────────────────────────────────────────────────────────────────────
create table if not exists public.candidates (
  id              uuid primary key default gen_random_uuid(),
  full_name       text not null,
  phone_number    text not null unique
                  check (phone_number ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),  -- E.164 US (NANP)
  email           text,
  visa_status     text,   -- e.g. OPT, STEM OPT, H-1B, H4 EAD, Green Card, US Citizen
  status          text not null default 'New'
                  check (status in ('New', 'Contacted', 'Follow-up', 'Interested', 'Closed', 'Not Interested')),
  notes           text,
  assigned_to     uuid references public.profiles (id) on delete set null,
  follow_up_at    timestamptz,
  do_not_call     boolean not null default false,
  last_called_at  timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.candidates add column if not exists follow_up_at timestamptz;
alter table public.candidates add column if not exists do_not_call boolean not null default false;

create index if not exists candidates_assigned_to_idx on public.candidates (assigned_to);
create index if not exists candidates_status_idx      on public.candidates (status);
create index if not exists candidates_created_at_idx  on public.candidates (created_at desc);
create index if not exists candidates_follow_up_idx   on public.candidates (assigned_to, follow_up_at) where follow_up_at is not null;

-- Column-level guard: sales reps may change ONLY `status`, `notes`, `follow_up_at`, and `do_not_call`.
-- (Admins and the service role — auth.uid() is null — are unrestricted.)
create or replace function public.guard_candidate_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.id            is distinct from old.id
    or new.full_name     is distinct from old.full_name
    or new.phone_number  is distinct from old.phone_number
    or new.email         is distinct from old.email
    or new.visa_status   is distinct from old.visa_status
    or new.assigned_to   is distinct from old.assigned_to
    or new.last_called_at is distinct from old.last_called_at
    or new.created_at    is distinct from old.created_at then
      raise exception 'Sales reps may only update status, notes, follow_up_at, and do_not_call'
        using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists candidates_guard_update on public.candidates;
create trigger candidates_guard_update
  before update on public.candidates
  for each row execute function public.guard_candidate_update();

alter table public.candidates enable row level security;

-- Admin: full CRUD
drop policy if exists "candidates_admin_all" on public.candidates;
create policy "candidates_admin_all" on public.candidates
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Sales: SELECT only their assigned rows
drop policy if exists "candidates_sales_select_assigned" on public.candidates;
create policy "candidates_sales_select_assigned" on public.candidates
  for select to authenticated
  using (assigned_to = auth.uid() and public.is_active_sales());

-- Sales: UPDATE only their assigned rows (and cannot re-assign them away)
drop policy if exists "candidates_sales_update_assigned" on public.candidates;
create policy "candidates_sales_update_assigned" on public.candidates
  for update to authenticated
  using (assigned_to = auth.uid() and public.is_active_sales())
  with check (assigned_to = auth.uid());

-- ───────────────────────────────────────────────────────────────────────────
-- 3. CALL LOGS
-- ───────────────────────────────────────────────────────────────────────────
create table if not exists public.call_logs (
  id                      uuid primary key default gen_random_uuid(),
  candidate_id            uuid references public.candidates (id) on delete set null,
  sales_rep_id            uuid references public.profiles (id) on delete set null,
  telnyx_call_control_id  text unique,
  telnyx_call_session_id  text,
  duration_seconds        int check (duration_seconds is null or duration_seconds >= 0),
  call_status             text not null default 'initiated',
  -- initiated | ringing | answered | completed | no-answer | busy | rejected | canceled | failed
  hangup_cause            text,
  disposition             text,
  notes                   text,
  recording_storage_path  text,
  telnyx_recording_id     text,
  recording_requested_at  timestamptz,
  answered_at             timestamptz,
  ended_at                timestamptz,
  created_at              timestamptz not null default now()
);

alter table public.call_logs add column if not exists disposition text;
alter table public.call_logs add column if not exists notes text;

create index if not exists call_logs_candidate_idx  on public.call_logs (candidate_id);
create index if not exists call_logs_rep_idx        on public.call_logs (sales_rep_id, created_at desc);
create index if not exists call_logs_created_idx    on public.call_logs (created_at desc);

alter table public.call_logs enable row level security;

-- ONLY admins can SELECT call logs (the table carries recording_storage_path).
drop policy if exists "call_logs_admin_select" on public.call_logs;
create policy "call_logs_admin_select" on public.call_logs
  for select to authenticated
  using (public.is_admin());

drop policy if exists "call_logs_admin_update" on public.call_logs;
create policy "call_logs_admin_update" on public.call_logs
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "call_logs_admin_delete" on public.call_logs;
create policy "call_logs_admin_delete" on public.call_logs
  for delete to authenticated
  using (public.is_admin());

-- Sales: INSERT their own call logs, for their own candidates, never with a recording path.
drop policy if exists "call_logs_sales_insert_own" on public.call_logs;
create policy "call_logs_sales_insert_own" on public.call_logs
  for insert to authenticated
  with check (
    sales_rep_id = auth.uid()
    and public.is_active_sales()
    and recording_storage_path is null
    and telnyx_recording_id is null
    and exists (
      select 1 from public.candidates c
      where c.id = candidate_id and c.assigned_to = auth.uid()
    )
  );

-- NOTE: there is deliberately NO select/update/delete policy for sales on call_logs.
-- Sales update call progress through /api/call-logs/[id] (server verifies ownership and
-- whitelists fields) and read their history through get_my_call_logs() below, which
-- never returns recording columns.

-- Sales-safe read access to their OWN call history WITHOUT recording columns.
-- has_recording only says whether a recording exists; the storage path never leaves the DB.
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

create or replace function public.get_my_call_stats(p_tz text default 'America/New_York')
returns table (calls_today int, connected_today int, talk_seconds_today int)
language sql
stable
security definer
set search_path = public
as $$
  select
    count(*)::int,
    count(*) filter (where l.answered_at is not null)::int,
    coalesce(sum(l.duration_seconds) filter (where l.answered_at is not null), 0)::int
  from public.call_logs l
  where l.sales_rep_id = auth.uid()
    and (l.created_at at time zone p_tz)::date = (now() at time zone p_tz)::date;
$$;

-- ───────────────────────────────────────────────────────────────────────────
-- 4. ADMIN ANALYTICS (aggregate RPCs, admin-only)
-- ───────────────────────────────────────────────────────────────────────────
drop function if exists public.admin_daily_call_stats(int, text);
drop function if exists public.admin_daily_call_stats(int, text, uuid);
create or replace function public.admin_daily_call_stats(
  p_days int default 14,
  p_tz text default 'America/New_York',
  p_rep_id uuid default null
)
returns table (day date, calls int, connected int, talk_seconds int)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  with days as (
    select generate_series(
      (now() at time zone p_tz)::date - (greatest(p_days, 1) - 1),
      (now() at time zone p_tz)::date,
      interval '1 day'
    )::date as d
  )
  select
    days.d,
    count(l.id)::int,
    count(l.id) filter (where l.answered_at is not null)::int,
    coalesce(sum(l.duration_seconds) filter (where l.answered_at is not null), 0)::int
  from days
  left join public.call_logs l
    on (l.created_at at time zone p_tz)::date = days.d
    and (p_rep_id is null or l.sales_rep_id = p_rep_id)
  group by days.d
  order by days.d;
end;
$$;

create or replace function public.admin_rep_performance(p_since timestamptz default now() - interval '30 days')
returns table (
  rep_id uuid,
  full_name text,
  email text,
  is_active boolean,
  leads_assigned int,
  calls int,
  connected int,
  talk_seconds int
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select
    p.id,
    p.full_name,
    p.email,
    p.is_active,
    (select count(*) from public.candidates c where c.assigned_to = p.id)::int,
    count(l.id)::int,
    count(l.id) filter (where l.answered_at is not null)::int,
    coalesce(sum(l.duration_seconds) filter (where l.answered_at is not null), 0)::int
  from public.profiles p
  left join public.call_logs l
    on l.sales_rep_id = p.id and l.created_at >= p_since
  where p.role = 'sales'
  group by p.id
  order by count(l.id) desc, p.full_name;
end;
$$;

-- ───────────────────────────────────────────────────────────────────────────
-- 5. PRIVILEGES
-- ───────────────────────────────────────────────────────────────────────────
revoke all on public.profiles, public.candidates, public.call_logs from anon;

revoke execute on function public.get_my_call_logs(uuid, int)            from public, anon;
revoke execute on function public.get_my_call_stats(text)                from public, anon;
revoke execute on function public.admin_daily_call_stats(int, text, uuid) from public, anon;
revoke execute on function public.admin_rep_performance(timestamptz)     from public, anon;
grant  execute on function public.get_my_call_logs(uuid, int)            to authenticated;
grant  execute on function public.get_my_call_stats(text)                to authenticated;
grant  execute on function public.admin_daily_call_stats(int, text, uuid) to authenticated;
grant  execute on function public.admin_rep_performance(timestamptz)     to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- 6. PRIVATE STORAGE BUCKET: call-recordings
-- ───────────────────────────────────────────────────────────────────────────
-- Creates a PRIVATE bucket (public = false). Files are uploaded only by the
-- server webhook using the service-role key (which bypasses RLS). There are
-- intentionally NO insert/update policies for `authenticated`, so no browser
-- client can write. SELECT (download / createSignedUrl) is restricted to admins.
--
-- Manual alternative: Dashboard → Storage → New bucket → name "call-recordings",
-- leave "Public bucket" OFF, then run only the policies below.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('call-recordings', 'call-recordings', false, 104857600, array['audio/mpeg', 'audio/mp3', 'audio/wav'])
on conflict (id) do update set public = false;

drop policy if exists "call_recordings_admin_select" on storage.objects;
create policy "call_recordings_admin_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'call-recordings'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin' and p.is_active
    )
  );

drop policy if exists "call_recordings_admin_delete" on storage.objects;
create policy "call_recordings_admin_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'call-recordings'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin' and p.is_active
    )
  );

-- ───────────────────────────────────────────────────────────────────────────
-- 7. BOOTSTRAP YOUR FIRST ADMIN
-- ───────────────────────────────────────────────────────────────────────────
-- Option A: `npm run create-admin -- admin@company.com 'StrongP@ss' "Admin Name"`
-- Option B: create the user in Dashboard → Authentication, then run:
--   update public.profiles set role = 'admin' where email = 'admin@company.com';


-- ───────────────────────────────────────────────────────────────────────────
-- 8. MONEY TRACKER (Admin-only company revenue & expenses ledger)
-- ───────────────────────────────────────────────────────────────────────────
create table if not exists public.finance_transactions (
  id              uuid primary key default gen_random_uuid(),
  type            text not null check (type in ('revenue', 'expense')),
  title           text not null,
  category        text not null,
  amount          numeric(12, 2) not null check (amount > 0),
  entry_date      date not null default current_date,
  payment_method  text not null default 'Bank Wire / ACH',
  status          text not null default 'cleared' check (status in ('cleared', 'pending')),
  candidate_id    uuid references public.candidates (id) on delete set null,
  rep_id          uuid references public.profiles (id) on delete set null,
  notes           text,
  created_at      timestamptz not null default now()
);

create index if not exists finance_transactions_date_idx on public.finance_transactions (entry_date desc);
create index if not exists finance_transactions_type_idx on public.finance_transactions (type);

alter table public.finance_transactions enable row level security;

drop policy if exists "finance_transactions_admin_all" on public.finance_transactions;
create policy "finance_transactions_admin_all" on public.finance_transactions
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.finance_transactions from anon;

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

-- ─── Custom pipeline sheet (admin-only table under the Pipeline board) ───
-- Run this once in the Supabase SQL editor (it is also part of schema.sql).
create table if not exists public.pipeline_fields (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 60),
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.pipeline_rows (
  id          uuid primary key default gen_random_uuid(),
  -- { "<field id>": "cell text", ... }
  data        jsonb not null default '{}'::jsonb,
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists pipeline_fields_pos_idx on public.pipeline_fields (position);
create index if not exists pipeline_rows_pos_idx   on public.pipeline_rows (position, created_at);

alter table public.pipeline_fields enable row level security;
alter table public.pipeline_rows   enable row level security;

drop policy if exists "pipeline_fields_admin_all" on public.pipeline_fields;
create policy "pipeline_fields_admin_all" on public.pipeline_fields
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "pipeline_rows_admin_all" on public.pipeline_rows;
create policy "pipeline_rows_admin_all" on public.pipeline_rows
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.pipeline_fields from anon;
revoke all on public.pipeline_rows   from anon;

-- Set one cell without overwriting other cells edited at the same time.
create or replace function public.set_pipeline_cell(p_row uuid, p_field uuid, p_value text)
returns void language plpgsql security invoker as $$
begin
  if not public.is_admin() then raise exception 'Forbidden'; end if;
  update public.pipeline_rows
     set data = case when coalesce(p_value, '') = '' then data - p_field::text
                     else data || jsonb_build_object(p_field::text, p_value) end
   where id = p_row;
end $$;

-- Remove a column's values from every row when the column is deleted.
create or replace function public.delete_pipeline_field(p_field uuid)
returns void language plpgsql security invoker as $$
begin
  if not public.is_admin() then raise exception 'Forbidden'; end if;
  delete from public.pipeline_fields where id = p_field;
  update public.pipeline_rows set data = data - p_field::text where data ? p_field::text;
end $$;
