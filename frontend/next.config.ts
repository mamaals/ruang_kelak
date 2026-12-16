import type { NextConfig } from 'next';

const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1').origin;
const wsOrigin = apiOrigin.replace(/^http/, 'ws');
const script = process.env.NODE_ENV === 'production' ? "'self' 'unsafe-inline'" : "'self' 'unsafe-inline' 'unsafe-eval'";
const csp = [
  "default-src 'self'", "connect-src 'self' " + apiOrigin + ' ' + wsOrigin, "img-src 'self' data: blob:", "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'", 'script-src ' + script, "font-src 'self' data:",
  "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'",
].join('; ');
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  async headers() { return [{ source: '/:path*', headers: [
    { key: 'Content-Security-Policy', value: csp }, { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  ] }]; },
};
export default config;
