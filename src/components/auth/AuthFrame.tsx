import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Grid } from '@astryxdesign/core/Grid';
import { Section } from '@astryxdesign/core/Section';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

/** The split card around the sign-up, sign-in and password screens: the form, then the promise. */
export function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <Center padding={4} minHeight="100%">
      <Card padding={0} width="100%" maxWidth={880}>
        <Grid columns={{ minWidth: 280, max: 2 }} gap={0} align="stretch">
          <Section variant="transparent" padding={6}>
            {children}
          </Section>
          <Section variant="muted" padding={8} height="100%">
            <Center axis="vertical" height="100%">
              <VStack gap={3}>
                <Text type="display-2" as="p">
                  Tell us your idea. Finish a real book that sounds like you.
                </Text>
                <Text type="body" color="secondary" as="p">
                  Your books are saved to your account and stay private.
                </Text>
              </VStack>
            </Center>
          </Section>
        </Grid>
      </Card>
    </Center>
  );
}
