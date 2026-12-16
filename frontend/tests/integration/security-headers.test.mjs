import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { APP, start } from './harness.mjs'

let t
before(async () => (t = await start()), { timeout: 120_000 })
after(() => t.stop())

const FIXED = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'cross-origin-opener-policy': 'same-origin',
}

async function page(path, init) {
  const response = await fetch(`${APP}${path}`, { redirect: 'manual', ...init })
  return { response, html: response.headers.get('content-type')?.includes('text/html') ? await response.text() : '' }
}

test('the home page, sign-in page, a signed-out app page and an API answer carry every header', async () => {
  for (const path of ['/', '/login', '/pricing', '/app', '/api/health']) {
    const { response } = await page(path)
    for (const [name, value] of Object.entries(FIXED)) assert.equal(response.headers.get(name), value, `${path} ${name}`)
    assert.match(response.headers.get('permissions-policy') ?? '', /microphone=\(self\).*camera=\(\)/, path)
    assert.ok(response.headers.get('content-security-policy'), `${path} has a Content-Security-Policy`)
  }
})

test('a built file has the fixed headers too', async () => {
  const { html } = await page('/login')
  const file = html.match(/\/_next\/static\/[^"']+\.js/)?.[0]
  assert.ok(file, 'the page loads a script file')
  const response = await fetch(`${APP}${file}`)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.headers.get('x-frame-options'), 'DENY')
})

test('this plain http test site sends no HSTS and does not upgrade requests', async () => {
  const { response } = await page('/login')
  assert.equal(response.headers.get('strict-transport-security'), null)
  assert.doesNotMatch(response.headers.get('content-security-policy'), /upgrade-insecure-requests/)
})

test('scripts run only with a secret number that changes on every request, and the page uses it', async () => {
  const a = await page('/login')
  const b = await page('/login')
  const nonce = (r) => r.response.headers.get('content-security-policy').match(/script-src[^;]*'nonce-([^']+)'/)?.[1]
  assert.ok(nonce(a) && nonce(b))
  assert.notEqual(nonce(a), nonce(b))
  assert.doesNotMatch(a.response.headers.get('content-security-policy'), /script-src[^;]*unsafe-(inline|eval)/)
  // Every script tag in the page, including our own small theme script, carries that number.
  const tags = [...a.html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0])
  assert.ok(tags.length >= 2, 'the page has scripts')
  for (const tag of tags) assert.ok(tag.includes(`nonce="${nonce(a)}"`), `no nonce on ${tag}`)
})

test('a page cannot be framed, and a forged framing request still gets the same refusal', async () => {
  const { response } = await page('/login', { headers: { 'Sec-Fetch-Dest': 'iframe' } })
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.equal(response.headers.get('x-frame-options'), 'DENY')
})

test('the secret number is not copied into a response the page did not ask for', async () => {
  const { response } = await page('/api/health')
  assert.equal(response.headers.get('x-nonce'), null)
})
