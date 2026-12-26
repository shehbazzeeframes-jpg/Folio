import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '../../components/auth/AuthForm';
import { AuthFrame } from '../../components/auth/AuthFrame';
import { pageTitle } from '../../components/pageTitle';
import { getUser } from '../../server/auth/session';

export const metadata: Metadata = { title: pageTitle('Sign in') };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ link?: string }> }) {
  if (await getUser()) redirect('/');
  const { link } = await searchParams;
  return (
    <AuthFrame>
      <AuthForm screen="signIn" isLinkExpired={link === 'expired'} />
    </AuthFrame>
  );
}
