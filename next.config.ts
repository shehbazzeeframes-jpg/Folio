import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  logging: {
    // Development would otherwise print what each form sends, email addresses included.
    serverFunctions: false,
    // The emailed links carry a one-time token in the address.
    incomingRequests: { ignore: [/\/auth\/confirm/] },
  },
};

export default nextConfig;
