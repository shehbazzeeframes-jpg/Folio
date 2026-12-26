import { AppShell } from '@astryxdesign/core/AppShell';
import { Token } from '@astryxdesign/core/Token';
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav';
import { PRODUCT_NAME } from '../../config';

/** The frame around every screen: the name, and the demo label while demo mode is on. */
export function AppFrame({ isDemo, children }: { isDemo: boolean; children: React.ReactNode }) {
  return (
    <AppShell
      topNav={
        <TopNav
          label="Main"
          heading={<TopNavHeading heading={PRODUCT_NAME} headingHref="/" />}
          endContent={isDemo ? <Token label="Demo mode" size="sm" /> : null}
        />
      }
    >
      {children}
    </AppShell>
  );
}
