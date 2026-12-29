'use server';

// Changes to books, for React's useActionState. Anyone can call these with anything.
import { revalidatePath } from 'next/cache';
import { readSession } from './auth/session';
import { isBookId } from './books';
import { createClient } from './db/client';

export type DeleteState = { status: 'idle' | 'deleted' | 'error'; message?: string };

/** One answer for every failure, so a foreign book looks the same as a missing one. */
const NOT_DELETED: DeleteState = { status: 'error', message: "That book couldn't be deleted." };

export async function deleteBook(_prev: DeleteState, form: FormData): Promise<DeleteState> {
  const session = await readSession();
  const id = form.get('id');
  if (session.status !== 'signed_in' || typeof id !== 'string' || !isBookId(id)) return NOT_DELETED;
  const supabase = await createClient();
  if (!supabase) return NOT_DELETED;
  // The chapters go with the book. The owner is checked here and again by row level security.
  const { data, error } = await supabase.from('books').delete().eq('id', id).eq('user_id', session.user.id).select('id');
  if (error) {
    console.error(`books: delete failed: ${error.code || 'no answer'}`);
    return NOT_DELETED;
  }
  // Also when nothing matched: the book may have gone in another tab, and its card should go too.
  revalidatePath('/');
  if (data.length === 0) return NOT_DELETED;
  return { status: 'deleted' };
}
