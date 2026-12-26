import { readSession } from './auth/session';
import { createClient } from './db/client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One of the signed-in user's books. Null when it does not exist or is not theirs, which row level
 * security makes the same thing. Throws when the database cannot be read, so that is never
 * shown as "not found".
 */
export async function getBook(id: string): Promise<{ id: string; title: string } | null> {
  if (!UUID.test(id)) return null;
  const { status } = await readSession();
  if (status === 'signed_out') return null;
  const supabase = status === 'signed_in' ? await createClient() : null;
  if (!supabase) throw new Error('The database cannot be reached.');
  const { data, error } = await supabase.from('books').select('id, title').eq('id', id).maybeSingle();
  if (error) throw new Error(`The book could not be read (${error.code || 'no answer'}).`);
  return data ? { id: String(data.id), title: String(data.title) } : null;
}
