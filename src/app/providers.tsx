'use client';

import { LinkProvider } from '@astryxdesign/core/Link';
import { Theme } from '@astryxdesign/core/theme';
import NextLink from 'next/link';
import { defaultThemeSlug, themes } from '../astryx-themes';

/** Light or dark follows the device. Astryx links move between pages without a full reload. */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <Theme theme={themes[defaultThemeSlug]}>
      <LinkProvider component={NextLink}>{children}</LinkProvider>
    </Theme>
  );
}
