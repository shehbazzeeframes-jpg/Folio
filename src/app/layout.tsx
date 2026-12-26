import type { Metadata } from 'next';
import './globals.css';
import { AppFrame } from '../components/shell/AppFrame';
import { PRODUCT_NAME } from '../config';
import { aiMode } from '../server/ai/mode';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: 'Tell us your idea. Finish a real book that sounds like you.',
};

// AI_MODE is read on each request, not frozen into the build.
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <AppFrame isDemo={aiMode() === 'demo'}>{children}</AppFrame>
        </Providers>
      </body>
    </html>
  );
}
