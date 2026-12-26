import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { confirmLink } from '../../../server/auth/confirm';

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  // A path, never a full address: the browser stays where it is, and the link cannot send it elsewhere.
  redirect(await confirmLink(query.get('token_hash'), query.get('type')));
}
