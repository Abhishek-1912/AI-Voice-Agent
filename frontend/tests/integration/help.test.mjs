// The Help screen, and our own "page not found" screens.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a

before(
  async () => {
    t = await start()
    a = await t.business('alpha')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

describe('help and error pages', { timeout: 300_000 }, () => {
  test('a signed-in business sees Help in the menu, with a way to reach us', async () => {
    const page = await t.request('/app/help', { cookie: a.cookie })
    assert.equal(page.status, 200)
    for (const part of ['Getting started', 'Common questions', 'Contact us', 'href="/app/help"', 'href="mailto:', 'href="tel:+91']) assert.ok(page.text.includes(part), part)
  })

  test('Help needs sign-in', async () => {
    assert.match((await t.request('/app/help')).location ?? '', /\/login/)
  })

  test('an unknown address and a missing item show our own page', async () => {
    const outside = await t.request('/no-such-page')
    assert.equal(outside.status, 404)
    assert.ok(outside.text.includes('Go to the home page'))
    const inside = await t.request('/app/agents/999999', { cookie: a.cookie })
    assert.equal(inside.status, 404)
    assert.ok(inside.text.includes('Go to Overview'))
  })
})
