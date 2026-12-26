'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Heading } from '@astryxdesign/core/Heading';
import { useAnnounce } from '@astryxdesign/core/hooks';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useActionState, useEffect, useRef, useState } from 'react';
import { PRODUCT_NAME } from '../../config';
import words from '../breakWords.module.css';
import {
  type AuthState,
  requestPasswordReset,
  setNewPassword,
  signIn,
  signUp,
} from '../../server/auth/actions';

const NEW_PASSWORD = { autoComplete: 'new-password', description: 'At least 8 characters' };

const SCREENS = {
  signUp: {
    action: signUp,
    heading: 'Create your account',
    subtitle: 'Save your books and come back to them any time.',
    button: 'Create account',
    hasEmail: true,
    password: { label: 'Password', ...NEW_PASSWORD },
    footer: { lead: 'Already have an account? ', label: 'Sign in', href: '/sign-in' },
  },
  signIn: {
    action: signIn,
    heading: 'Sign in',
    subtitle: 'Pick up where you left off.',
    button: 'Sign in',
    hasEmail: true,
    password: { label: 'Password', autoComplete: 'current-password' },
    footer: { lead: `New to ${PRODUCT_NAME}? `, label: 'Create an account', href: '/sign-up' },
  },
  forgotPassword: {
    action: requestPasswordReset,
    heading: 'Reset your password',
    subtitle: "Enter your email and we'll send you a link.",
    button: 'Send reset link',
    hasEmail: true,
    password: null,
    footer: { lead: 'Remembered it? ', label: 'Sign in', href: '/sign-in' },
  },
  resetPassword: {
    action: setNewPassword,
    heading: 'Choose a new password',
    subtitle: "Save it and you'll go to your library.",
    button: 'Save new password',
    hasEmail: false,
    password: { label: 'New password', ...NEW_PASSWORD },
    footer: null,
  },
};

const IDLE: AuthState = { status: 'idle' };

/** What the sign-in page says after an emailed link. */
const NOTICES = {
  confirmed: {
    status: 'success',
    title: 'Your email is confirmed',
    description: 'Sign in to continue. If your password doesn\'t work, choose a new one with "Forgot your password?".',
  },
  expired: {
    status: 'warning',
    title: 'That link no longer works',
    description:
      "A link works once and only for a limited time. If you've already confirmed your account, sign in. If not, create your account again to get a new link. For a new password, ask for another reset link.",
  },
  unavailable: {
    status: 'error',
    title: "The database isn't running. Start it with npm run db:start.",
    description: 'Then open the emailed link again.',
  },
} as const;

export type LinkNotice = keyof typeof NOTICES;

/** One of the four account forms, with its errors and, after an email is sent, "Check your email". */
export function AuthForm({
  screen,
  notice,
}: {
  screen: keyof typeof SCREENS;
  notice?: LinkNotice | undefined;
}) {
  const { action, heading, subtitle, button, hasEmail, password: passwordField, footer } = SCREENS[screen];
  const [state, formAction, isPending] = useActionState(action, IDLE);
  const [email, setEmail] = useState(state.email ?? '');
  const [password, setPassword] = useState('');
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const announce = useAnnounce();

  // Runs once for each answer from the server, so the same message is heard again.
  useEffect(() => {
    if (state.status === 'sent') backRef.current?.focus();
    if (state.status !== 'error') return;
    if (state.field) {
      (state.field === 'email' ? emailRef : passwordRef).current?.focus();
      return;
    }
    if (state.message) announce(state.message, 'assertive');
    if (screen === 'signIn') {
      setPassword('');
      passwordRef.current?.focus();
    }
  }, [state, screen, announce]);

  if (state.status === 'sent') {
    return (
      <EmptyState
        headingLevel={1}
        title="Check your email"
        className={words.anywhere}
        description={state.message ?? ''}
        actions={<Button ref={backRef} label="Back to sign in" variant="primary" href="/sign-in" />}
      />
    );
  }

  const error = !isPending && state.status === 'error' ? state : null;
  const fieldStatus = (field: 'email' | 'password') =>
    error?.field === field ? { status: { type: 'error' as const, message: error.message ?? '' } } : {};

  const passwordInput = passwordField ? (
    <TextInput
      ref={passwordRef}
      type="password"
      htmlName="password"
      {...passwordField}
      value={password}
      onChange={setPassword}
      isReadOnly={isPending}
      {...fieldStatus('password')}
    />
  ) : null;

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={1}>{heading}</Heading>
        <Text type="body" color="secondary" as="p">
          {subtitle}
        </Text>
      </VStack>
      {error && !error.field ? <Banner status="error" title={error.message} /> : null}
      {notice && state.status !== 'error' ? <Banner {...NOTICES[notice]} /> : null}
      <form action={formAction} noValidate>
        <VStack gap={4}>
          <FormLayout defaultOptionality="required">
            {hasEmail ? (
              <TextInput
                ref={emailRef}
                label="Email"
                type="email"
                htmlName="email"
                autoComplete="email"
                value={email}
                onChange={setEmail}
                isReadOnly={isPending}
                {...fieldStatus('email')}
              />
            ) : null}
            {screen === 'signIn' ? (
              <VStack gap={1}>
                {passwordInput}
                <VStack hAlign="end">
                  <Link href="/forgot-password" type="supporting" hasUnderline>
                    Forgot your password?
                  </Link>
                </VStack>
              </VStack>
            ) : (
              passwordInput
            )}
          </FormLayout>
          <Button type="submit" label={button} variant="primary" size="lg" width="100%" isLoading={isPending} />
        </VStack>
      </form>
      {footer ? (
        <Text type="supporting" color="secondary" as="p">
          {footer.lead}
          <Link href={footer.href} type="supporting" hasUnderline>
            {footer.label}
          </Link>
        </Text>
      ) : null}
    </VStack>
  );
}
