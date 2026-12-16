import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { APP, start } from './harness.mjs'

let t
before(async () => (t = await start()), { timeout: 120_000 })
after(() => t.stop())

const EXPECTED = {
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(self)',
  'strict-transport-security': 'max-age=31536000',
}

test('every answer carries the security headers and does not name the framework', async () => {
  // A public page, the sign-in page, a redirect to it, an API answer, a missing page and a file.
  for (const path of ['/', '/login', '/app', '/api/health', '/no-such-page', '/icon.svg']) {
    const answer = await fetch(APP + path, { redirect: 'manual' })
    for (const [name, value] of Object.entries(EXPECTED)) {
      assert.equal(answer.headers.get(name), value, `${name} on ${path}`)
    }
    assert.equal(answer.headers.get('x-powered-by'), null, path)
  }
})
