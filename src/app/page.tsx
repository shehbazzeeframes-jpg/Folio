import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Section } from '@astryxdesign/core/Section';

export default function Home() {
  return (
    <Section variant="transparent" padding={6}>
      <EmptyState
        headingLevel={1}
        title="Your library is on its way"
        description="Signing in and your books arrive in the next steps."
      />
    </Section>
  );
}
