// The browser-protection headers of the website. Plain JavaScript so next.config.mjs, proxy.ts and the tests can all use it.
//
// Two groups:
//  * fixed headers (staticHeaders): the same on every response, set in next.config.mjs;
//  * the Content-Security-Policy (contentSecurityPolicy): has a new secret number (nonce) on every request, set in proxy.ts.
//
// The one deliberate gap: styles may be inline ('unsafe-inline'). React and the font loader write style attributes, and a style
// cannot run code. Scripts get no such exception: only a script that carries this request's nonce runs.

/** True when the website's own address is https. HSTS and "upgrade insecure requests" would break a plain http test site. */
export function isHttps(siteUrl) {
  return typeof siteUrl === 'string' && siteUrl.startsWith('https://')
}

const TWO_YEARS = 63072000

/** @returns {{ key: string, value: string }[]} */
export function staticHeaders({ https }) {
  const headers = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'X-DNS-Prefetch-Control', value: 'off' },
    // Our test call needs the microphone, on our own pages only.
    { key: 'Permissions-Policy', value: 'microphone=(self), camera=(), geolocation=(), payment=(), usb=(), interest-cohort=()' },
  ]
  if (https) headers.push({ key: 'Strict-Transport-Security', value: `max-age=${TWO_YEARS}; includeSubDomains` })
  return headers
}

/** @param {{ nonce: string, https: boolean, development: boolean }} options */
export function contentSecurityPolicy({ nonce, https, development }) {
  const directives = [
    "default-src 'self'",
    // 'strict-dynamic' lets a script that carries the nonce load its own helpers. The development server needs eval.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self' blob:",
    `connect-src 'self'${development ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ]
  if (https) directives.push('upgrade-insecure-requests')
  return directives.join('; ')
}
