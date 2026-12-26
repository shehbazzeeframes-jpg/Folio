'use client';

import { Button } from '@astryxdesign/core/Button';
import { useFormStatus } from 'react-dom';

/** The submit button of the top bar's sign-out form. */
export function SignOutButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" label="Sign out" variant="ghost" size="sm" isLoading={pending} />;
}
