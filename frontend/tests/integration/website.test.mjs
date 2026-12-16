// The public pages a visitor and a search engine see.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { APP, start } from './harness.mjs'

let t
before(async () => (t = await start()), { timeout: 120_000 })
after(() => t.stop())

const get = async (path) => {
  const response = await fetch(`${APP}${path}`, { redirect: 'manual' })
  return { status: response.status, body: await response.text() }
}

test('the features page is open to everyone and says what is not there yet', async () => {
  const { status, body } = await get('/features')
  assert.equal(status, 200)
  assert.match(body, /Not available yet/)
  assert.match(body, /Real phone calls/)
})

test('search engines get a list of the public pages only', async () => {
  const map = await get('/sitemap.xml')
  assert.equal(map.status, 200)
  for (const path of ['/features', '/pricing', '/contact', '/terms', '/privacy', '/refund']) assert.ok(map.body.includes(`${APP}${path}</loc>`), path)
  assert.doesNotMatch(map.body, /\/app|\/admin|\/invite/)
})

test('search engines are told to stay out of the workspace', async () => {
  const robots = await get('/robots.txt')
  assert.equal(robots.status, 200)
  for (const path of ['/app', '/admin', '/api/']) assert.ok(robots.body.includes(`Disallow: ${path}`), path)
  assert.match(robots.body, /Sitemap: http:\/\/localhost:\d+\/sitemap\.xml/)
})
