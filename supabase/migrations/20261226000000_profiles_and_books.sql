-- US-04: profiles and books. Every table has row level security, so a user reaches only their own
-- rows, through the app or the database's own API. Visitors (the anon role) reach nothing.

-- Functions here are not reachable through the API, which serves only the public schema.
create schema if not exists private;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) <= 200 and char_length(btrim(title)) >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index books_user_id_idx on public.books (user_id);

alter table public.profiles enable row level security;
alter table public.books enable row level security;

-- Start from no rights, whatever the defaults are, then give back what each role needs.
revoke all on table public.profiles, public.books from anon, authenticated;
grant select on table public.profiles to authenticated;
grant select, insert, update, delete on table public.books to authenticated;
grant all on table public.profiles, public.books to service_role;

-- A profile is made by the trigger below and removed with its user, so it can only be read.
create policy "Users read their own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

create policy "Users read their own books" on public.books
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "Users add their own books" on public.books
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Users change their own books" on public.books
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete their own books" on public.books
  for delete to authenticated using ((select auth.uid()) = user_id);

create function private.create_profile() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.create_profile();

-- Users who signed up before this migration.
insert into public.profiles (id) select id from auth.users on conflict do nothing;

create function private.touch_updated_at() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger books_touch_updated_at
  before update on public.books
  for each row execute function private.touch_updated_at();

revoke all on all functions in schema private from public;
