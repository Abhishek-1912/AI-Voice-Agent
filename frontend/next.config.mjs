import { isHttps, staticHeaders } from './lib/security-headers.mjs'

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // The Content-Security-Policy changes on every request, so proxy.ts sets that one.
  headers: async () => [{ source: '/:path*', headers: staticHeaders({ https: isHttps(process.env.BETTER_AUTH_URL) }) }],
}

export default nextConfig
