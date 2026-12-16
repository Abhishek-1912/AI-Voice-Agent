import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentSecurityPolicy, isHttps, staticHeaders } from '../../lib/security-headers.mjs'

const get = (list, name) => list.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value
const directive = (csp, name) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? ''

test('every page and file gets the fixed protective headers', () => {
  const headers = staticHeaders({ https: false })
  assert.equal(get(headers, 'X-Content-Type-Options'), 'nosniff')
  assert.equal(get(headers, 'X-Frame-Options'), 'DENY')
  assert.equal(get(headers, 'Referrer-Policy'), 'strict-origin-when-cross-origin')
  assert.equal(get(headers, 'Cross-Origin-Opener-Policy'), 'same-origin')
  assert.equal(get(headers, 'X-DNS-Prefetch-Control'), 'off')
})

test('the microphone is allowed for our own pages only, and nothing else sensitive', () => {
  const policy = get(staticHeaders({ https: false }), 'Permissions-Policy')
  assert.match(policy, /microphone=\(self\)/)
  for (const feature of ['camera', 'geolocation', 'payment', 'usb']) assert.match(policy, new RegExp(`${feature}=\\(\\)`))
})

test('HSTS is sent on https only, so a plain local site is never forced to https', () => {
  assert.equal(get(staticHeaders({ https: false }), 'Strict-Transport-Security'), undefined)
  assert.match(get(staticHeaders({ https: true }), 'Strict-Transport-Security'), /^max-age=\d{8,}; includeSubDomains$/)
})

test('https is read from the website address setting', () => {
  assert.equal(isHttps('https://app.example.com'), true)
  assert.equal(isHttps('http://localhost:3000'), false)
  assert.equal(isHttps(undefined), false)
})

test('scripts need this request\'s secret number, and nothing may frame or embed us', () => {
  const csp = contentSecurityPolicy({ nonce: 'abc123', https: false, development: false })
  const script = directive(csp, 'script-src')
  assert.match(script, /'nonce-abc123'/)
  assert.doesNotMatch(script, /unsafe-inline|unsafe-eval|\*/)
  assert.equal(directive(csp, 'default-src'), "default-src 'self'")
  assert.equal(directive(csp, 'object-src'), "object-src 'none'")
  assert.equal(directive(csp, 'frame-ancestors'), "frame-ancestors 'none'")
  assert.equal(directive(csp, 'base-uri'), "base-uri 'self'")
  assert.equal(directive(csp, 'form-action'), "form-action 'self'")
})

test('the site can load its own pictures, fonts and recordings, and call only itself', () => {
  const csp = contentSecurityPolicy({ nonce: 'n', https: false, development: false })
  assert.match(directive(csp, 'img-src'), /'self'.*data:/)
  assert.equal(directive(csp, 'font-src'), "font-src 'self'")
  assert.match(directive(csp, 'media-src'), /'self'.*blob:/)
  assert.equal(directive(csp, 'connect-src'), "connect-src 'self'")
})

test('every request gets its own nonce in the header, and a plain http site is not upgraded', () => {
  assert.notEqual(contentSecurityPolicy({ nonce: 'a', https: false, development: false }), contentSecurityPolicy({ nonce: 'b', https: false, development: false }))
  assert.doesNotMatch(contentSecurityPolicy({ nonce: 'a', https: false, development: false }), /upgrade-insecure-requests/)
  assert.match(contentSecurityPolicy({ nonce: 'a', https: true, development: false }), /upgrade-insecure-requests/)
})

test('only the development server may use eval', () => {
  assert.match(directive(contentSecurityPolicy({ nonce: 'a', https: false, development: true }), 'script-src'), /'unsafe-eval'/)
  assert.doesNotMatch(contentSecurityPolicy({ nonce: 'a', https: true, development: false }), /unsafe-eval/)
})
