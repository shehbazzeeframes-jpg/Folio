import { AppShell } from '@astryxdesign/core/AppShell';
import { HStack } from '@astryxdesign/core/HStack';
import { Token } from '@astryxdesign/core/Token';
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav';
import { PRODUCT_NAME } from '../../config';
import { signOut } from '../../server/auth/actions';
import { SignOutButton } from './SignOutButton';

/** The frame around every screen: the name, the demo label while demo mode is on, and sign out. */
export function AppFrame({
  isDemo,
  isSignedIn,
  children,
}: {
  isDemo: boolean;
  isSignedIn: boolean;
  children: React.ReactNode;
}) {
  return (
    <AppShell
      topNav={
        <TopNav
          label="Main"
          heading={<TopNavHeading heading={PRODUCT_NAME} headingHref="/" />}
          endContent={
            <HStack gap={2} vAlign="center">
              {isDemo ? <Token label="Demo mode" size="sm" /> : null}
              {isSignedIn ? (
                <form action={signOut}>
                  <SignOutButton />
                </form>
              ) : null}
            </HStack>
          }
        />
      }
    >
      {children}
    </AppShell>
  );
}
