-- Run once in Supabase: SQL Editor > New query > paste > Run.
-- One row per signed-in user. Each person can only ever read or change their own row.
create table if not exists public.progress (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  consent_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint progress_size check (pg_column_size(data) < 1500000)
);

alter table public.progress enable row level security;

drop policy if exists "own row: read"   on public.progress;
drop policy if exists "own row: insert" on public.progress;
drop policy if exists "own row: update" on public.progress;
drop policy if exists "own row: delete" on public.progress;
create policy "own row: read"   on public.progress for select using (auth.uid() = user_id);
create policy "own row: insert" on public.progress for insert with check (auth.uid() = user_id);
create policy "own row: update" on public.progress for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own row: delete" on public.progress for delete using (auth.uid() = user_id);

-- Lets a signed-in user delete their whole account (and, by cascade, their row).
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = public, auth as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
