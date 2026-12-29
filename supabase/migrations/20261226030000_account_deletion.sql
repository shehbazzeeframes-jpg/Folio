-- Deleting an account failed once a book had a chapter: the cascade fires this trigger as the sign-in
-- server, which may not touch books. It only moves "last edited", and row level security has already
-- passed on the chapter itself, so it may run as its owner.
alter function private.touch_book_of_chapter() security definer;
