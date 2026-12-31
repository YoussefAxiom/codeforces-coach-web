-- CF Coach: schema, indexes and row level security.
-- Run this once in the Supabase SQL editor of a fresh project.
-- Every row belongs to the account that created it; the database, not the UI, enforces that.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  handle text,
  cf_rating integer,
  cf_max_rating integer,
  cf_rank text not null default 'unrated',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.solved_problems (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  problem_key text not null,
  contest_id integer,
  problem_index text not null default '',
  name text not null default '',
  rating integer,
  tags text[] not null default '{}',
  source text not null default 'manual' check (source in ('import', 'manual')),
  solved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint solved_problems_one_row_per_problem unique (user_id, problem_key)
);

create index if not exists solved_problems_user_recent
  on public.solved_problems (user_id, solved_at desc);

alter table public.profiles enable row level security;
alter table public.solved_problems enable row level security;

drop policy if exists "profiles are readable by their owner" on public.profiles;
create policy "profiles are readable by their owner"
  on public.profiles for select
  using (auth.uid() = user_id);

drop policy if exists "profiles are insertable by their owner" on public.profiles;
create policy "profiles are insertable by their owner"
  on public.profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "profiles are updatable by their owner" on public.profiles;
create policy "profiles are updatable by their owner"
  on public.profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "solved rows are readable by their owner" on public.solved_problems;
create policy "solved rows are readable by their owner"
  on public.solved_problems for select
  using (auth.uid() = user_id);

drop policy if exists "solved rows are insertable by their owner" on public.solved_problems;
create policy "solved rows are insertable by their owner"
  on public.solved_problems for insert
  with check (auth.uid() = user_id);

drop policy if exists "solved rows are updatable by their owner" on public.solved_problems;
create policy "solved rows are updatable by their owner"
  on public.solved_problems for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "solved rows are deletable by their owner" on public.solved_problems;
create policy "solved rows are deletable by their owner"
  on public.solved_problems for delete
  using (auth.uid() = user_id);

-- Table privileges for signed-in users. Supabase's default privileges do not always
-- reach tables created from the SQL editor, so grant them explicitly: without these
-- the API answers "permission denied for table" even though the policies are right.
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.solved_problems to authenticated;
grant usage, select on all sequences in schema public to authenticated;
