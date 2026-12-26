import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Section } from '@astryxdesign/core/Section';
import type { Metadata } from 'next';
import { pageTitle } from '../components/pageTitle';

export const metadata: Metadata = { title: pageTitle('Page not found') };

export default function NotFound() {
  return (
    <Section variant="transparent" padding={6}>
      <EmptyState
        headingLevel={1}
        title="We couldn't find that page"
        description="It may have been removed, or the address may be wrong."
        actions={<Button label="Go to your library" variant="primary" href="/" />}
      />
    </Section>
  );
}
