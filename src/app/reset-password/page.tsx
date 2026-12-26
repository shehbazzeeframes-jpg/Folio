import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '../../components/auth/AuthForm';
import { AuthFrame } from '../../components/auth/AuthFrame';
import { pageTitle } from '../../components/pageTitle';
import { canSetPassword } from '../../server/auth/session';

export const metadata: Metadata = { title: pageTitle('Choose a new password') };

export default async function ResetPasswordPage() {
  if (!(await canSetPassword())) redirect('/forgot-password');
  return (
    <AuthFrame>
      <AuthForm screen="resetPassword" />
    </AuthFrame>
  );
}
