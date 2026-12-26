import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '../../components/auth/AuthForm';
import { AuthFrame } from '../../components/auth/AuthFrame';
import { pageTitle } from '../../components/pageTitle';
import { getUser } from '../../server/auth/session';

export const metadata: Metadata = { title: pageTitle('Reset your password') };

export default async function ForgotPasswordPage() {
  if (await getUser()) redirect('/');
  return (
    <AuthFrame>
      <AuthForm screen="forgotPassword" />
    </AuthFrame>
  );
}
