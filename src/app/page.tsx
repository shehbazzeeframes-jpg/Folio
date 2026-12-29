import type { Metadata } from 'next';
import { Library } from '../components/library/Library';
import { pageTitle } from '../components/pageTitle';
import { requireUser } from '../server/auth/session';
import { listBooks } from '../server/books';

export const metadata: Metadata = { title: pageTitle('Library') };

export default async function LibraryPage() {
  const user = await requireUser();
  return <Library email={user.email ?? ''} books={await listBooks()} />;
}
