import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const nextConfig: NextConfig = {
  // Minimal self-contained server for the container image.
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // Local development only: in the cluster the Ingress routes /api to the gateway.
  async rewrites() {
    const gateway = process.env.DEV_API_GATEWAY_URL;
    return gateway ? [{ source: '/api/:path*', destination: `${gateway}/api/:path*` }] : [];
  },
};

export default nextConfig;
