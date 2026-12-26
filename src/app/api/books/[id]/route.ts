import { readSession } from '../../../../server/auth/session';
import { getBook } from '../../../../server/books';

const answer = (status: number, body: object) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

const unavailable = () => answer(503, { error: 'database_unavailable' });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { status } = await readSession();
  if (status === 'unavailable') return unavailable();
  if (status === 'signed_out') return answer(401, { error: 'signed_out' });
  const { id } = await params;
  try {
    const book = await getBook(id);
    return book ? answer(200, { id: book.id, title: book.title }) : answer(404, { error: 'not_found' });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return unavailable();
  }
}
