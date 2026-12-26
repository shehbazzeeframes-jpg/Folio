-- US-04: an access token outlives its session. After a sign out or a password reset it stays valid
-- until it expires, so row level security also asks whether the session still exists.
--
-- Restrictive policies are required on top of the ones that decide whose rows these are. Every later
-- table with a user's data needs the same one.

-- Security definer, because a signed-in user cannot read auth.sessions. It answers only about the
-- session named in the caller's own verified token.
create function private.session_is_live() returns boolean
  language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions
    where id = (auth.jwt() ->> 'session_id')::uuid
      and user_id = auth.uid()
      and (not_after is null or not_after > now())
  );
$$;

-- No use of the schema is granted: policies need only the right to run the function, and without
-- that use it cannot be called by name.
revoke all on function private.session_is_live() from public;
grant execute on function private.session_is_live() to authenticated;

-- In a sub-select, so it runs once per query and not once per row.
create policy "The session has not ended" on public.profiles
  as restrictive for all to authenticated
  using ((select private.session_is_live()));

create policy "The session has not ended" on public.books
  as restrictive for all to authenticated
  using ((select private.session_is_live()))
  with check ((select private.session_is_live()));
