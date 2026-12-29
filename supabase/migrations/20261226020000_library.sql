-- US-05: what the library shows. Books gain a genre, a planned length and the author's last place,
-- and get chapters. The defaults keep existing rows valid; nothing is removed.

alter table public.books
  add column genre text not null default 'romance' check (char_length(genre) between 1 and 50),
  add column planned_chapters integer not null default 10 check (planned_chapters between 1 and 200),
  add column last_step text check (last_step in ('interview', 'style', 'blueprint', 'writing')),
  add column last_chapter integer check (last_chapter >= 1);

create table public.chapters (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books (id) on delete cascade,
  number integer not null check (number >= 1),
  title text not null check (char_length(title) <= 200 and char_length(btrim(title)) >= 1),
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Also the index that finds a book's chapters.
  unique (book_id, number)
);

alter table public.chapters enable row level security;

revoke all on table public.chapters from anon, authenticated;
grant select, insert, update, delete on table public.chapters to authenticated;
grant all on table public.chapters to service_role;

-- A chapter belongs to whoever owns its book.
create policy "Users read their own chapters" on public.chapters
  for select to authenticated
  using (exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid())));

create policy "Users add chapters to their own books" on public.chapters
  for insert to authenticated
  with check (exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid())));

create policy "Users change their own chapters" on public.chapters
  for update to authenticated
  using (exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid())))
  with check (exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid())));

create policy "Users delete their own chapters" on public.chapters
  for delete to authenticated
  using (exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid())));

create policy "The session has not ended" on public.chapters
  as restrictive for all to authenticated
  using ((select private.session_is_live()))
  with check ((select private.session_is_live()));

-- "Last edited": an update that sets updated_at to a new value keeps it.
create or replace function private.touch_updated_at() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if new.updated_at is not distinct from old.updated_at then
    new.updated_at = now();
  end if;
  return new;
end;
$$;

create trigger chapters_touch_updated_at
  before update on public.chapters
  for each row execute function private.touch_updated_at();

-- A change to a chapter is an edit of its book. Runs as the caller, so row level security still
-- applies. When the book itself is being deleted there is no row left to update.
create function private.touch_book_of_chapter() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    update public.books set updated_at = now() where id = old.book_id;
  end if;
  if tg_op = 'INSERT' then
    update public.books set updated_at = now() where id = new.book_id;
  elsif tg_op = 'UPDATE' then
    if new.book_id <> old.book_id then
      update public.books set updated_at = now() where id = new.book_id;
    end if;
  end if;
  return null;
end;
$$;

create trigger chapters_touch_book
  after insert or update or delete on public.chapters
  for each row execute function private.touch_book_of_chapter();

revoke all on function private.touch_book_of_chapter() from public;
