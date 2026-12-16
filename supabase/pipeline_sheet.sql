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
