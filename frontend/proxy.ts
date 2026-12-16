import { NextResponse, type NextRequest } from 'next/server'
import { contentSecurityPolicy, isHttps } from '@/lib/security-headers.mjs'

/**
 * Gives every page and API answer its own Content-Security-Policy with a fresh secret number (nonce).
 * Next.js puts that number on its own scripts; app/layout.tsx puts it on ours (read from the x-nonce request header).
 * The fixed headers (framing, sniffing, HSTS, microphone) are in next.config.mjs.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const policy = contentSecurityPolicy({
    nonce,
    https: isHttps(process.env.BETTER_AUTH_URL),
    development: process.env.NODE_ENV === 'development',
  })

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', policy)

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set('Content-Security-Policy', policy)
  return response
}

export const config = {
  // Built files and images are not pages: they get the fixed headers only.
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }] }],
}
