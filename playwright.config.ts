import { defineConfig } from '@playwright/test';

/** Runs the built app twice: in demo mode, and in claude mode to check the label goes. No page calls the AI. */
const server = (port: number, mode: 'demo' | 'claude') => ({
  command: `npx next start -H localhost -p ${port}`,
  url: `http://localhost:${port}`,
  // A dummy key wins over one in .env.local, so no browser test can ever be billed.
  // APP_URL sends the emailed links back to this server, not to the one on port 3000.
  env: {
    AI_MODE: mode,
    ANTHROPIC_API_KEY: 'not-a-real-key',
    ANTHROPIC_AUTH_TOKEN: '',
    APP_URL: `http://localhost:${port}`,
  },
  reuseExistingServer: false,
});

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.e2e.ts',
  webServer: [server(3100, 'demo'), server(3101, 'claude')],
  // Windows has Edge already, so no test browser needs downloading there.
  use: { baseURL: 'http://localhost:3100', ...(process.platform === 'win32' ? { channel: 'msedge' } : {}) },
});
