import { readSession } from './auth/session';
import { createClient } from './db/client';

export type BookSummary = {
  id: string;
  title: string;
  genre: string; // ready to show, e.g. "Self-help"
  plannedChapters: number;
  approvedChapters: number;
  updatedAt: string; // ISO time
};

export type BookDetail = BookSummary & {
  lastStep: 'interview' | 'style' | 'blueprint' | 'writing' | null;
  lastChapter: { number: number; title: string | null } | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isBookId = (id: string): boolean => UUID.test(id);

const COLUMNS = 'id, title, genre, planned_chapters, updated_at';

type BookRow = { id: string; title: string; genre: string; planned_chapters: number; updated_at: string };

const genreName = (slug: string) => slug.charAt(0).toUpperCase() + slug.slice(1);

const summary = (row: BookRow, approvedChapters: number): BookSummary => ({
  id: row.id,
  title: row.title,
  genre: genreName(row.genre),
  plannedChapters: row.planned_chapters,
  approvedChapters,
  updatedAt: new Date(row.updated_at).toISOString(),
});

/** The database as the signed-in user, or null for a visitor. Throws when it cannot be reached. */
async function signedInClient() {
  const { status } = await readSession();
  if (status === 'signed_out') return null;
  const supabase = status === 'signed_in' ? await createClient() : null;
  if (!supabase) throw new Error('The database cannot be reached.');
  return supabase;
}

/** The signed-in user's books, newest edit first. Throws rather than showing a failure as no books. */
export async function listBooks(): Promise<BookSummary[]> {
  const supabase = await signedInClient();
  if (!supabase) return [];
  // The filter narrows the count only: a book with no approved chapter is still listed.
  const { data, error } = await supabase
    .from('books')
    .select(`${COLUMNS}, chapters(count)`)
    .eq('chapters.approved', true)
    .order('updated_at', { ascending: false });
  if (error) throw new Error(`The books could not be read (${error.code || 'no answer'}).`);
  return (data as (BookRow & { chapters: { count: number }[] })[]).map((row) =>
    summary(row, row.chapters[0]?.count ?? 0),
  );
}

/**
 * One of the signed-in user's books. Null when it does not exist or is not theirs, which row level
 * security makes the same thing. Throws when the database cannot be read, so that is never
 * shown as "not found".
 */
export async function getBook(id: string): Promise<BookDetail | null> {
  if (!isBookId(id)) return null;
  const supabase = await signedInClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('books')
    .select(`${COLUMNS}, last_step, last_chapter, chapters(number, title, approved)`)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`The book could not be read (${error.code || 'no answer'}).`);
  if (!data) return null;
  const row = data as BookRow & {
    last_step: BookDetail['lastStep'];
    last_chapter: number | null;
    chapters: { number: number; title: string; approved: boolean }[];
  };
  const last = row.last_chapter;
  return {
    ...summary(row, row.chapters.filter((chapter) => chapter.approved).length),
    lastStep: row.last_step,
    lastChapter:
      last === null ? null : { number: last, title: row.chapters.find((c) => c.number === last)?.title ?? null },
  };
}
