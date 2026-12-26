import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Section } from '@astryxdesign/core/Section';
import type { Metadata } from 'next';
import words from '../components/breakWords.module.css';
import { pageTitle } from '../components/pageTitle';
import { requireUser } from '../server/auth/session';

export const metadata: Metadata = { title: pageTitle('Library') };

export default async function LibraryPage() {
  const user = await requireUser();
  return (
    <Section variant="transparent" padding={6}>
      <EmptyState
        headingLevel={1}
        title="Your library"
        className={words.anywhere}
        description={`You're signed in as ${user.email}. Starting a book comes in a later step.`}
      />
    </Section>
  );
}
