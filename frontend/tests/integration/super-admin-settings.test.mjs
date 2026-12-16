// The Super Admin's platform settings: price, free credit and limits, changed without a restart.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, owner, a
before(
  async () => {
    t = await start({ OWNER_USER_ID: 'product-owner' })
    a = await t.business('alpha')
    owner = await t.person('boss')
    await t.db.query(`update "user" set email = 'moving-' || email where id = $1`, [owner.userId])
    await t.db.query(
      `insert into "user" select (jsonb_populate_record(u, jsonb_build_object('id', 'product-owner', 'email', $2::text, 'twoFactorEnabled', true))).* from "user" u where id = $1`,
      [owner.userId, owner.email],
    )
    for (const table of ['account', 'session']) await t.db.query(`update "${table}" set "userId" = 'product-owner' where "userId" = $1`, [owner.userId])
    await t.db.query(`delete from "user" where id = $1`, [owner.userId])
    owner.userId = 'product-owner'
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const form = async () => {
  const found = (await t.forms('/admin/settings', owner)).find((f) => f.html.includes('name="price"'))
  assert.ok(found, 'no settings form')
  return found
}
const stored = () => t.rows('select key, value from platform_settings order by key')
const text = async (url, cookie) => (await t.request(url, { cookie })).text

describe('super admin settings', { timeout: 300_000 }, () => {
  test('only the owner changes them, with a reason and a sensible value', async () => {
    const f = await form()
    await t.submit(f, a, { price: '3.50', reason: 'x' })
    await t.submit(f, owner, { price: '3.50', reason: ' ' })
    await t.submit(f, owner, { price: 'cheap', reason: 'x' })
    await t.submit(f, owner, { testMessages: '-1', reason: 'x' })
    assert.deepEqual(await stored(), [])
    assert.equal((await t.request('/admin/settings', { cookie: a.cookie })).status, 404)
  })

  test('a new price and free credit apply at once, and are recorded', async () => {
    await t.submit(await form(), owner, { price: '3.50', welcome: '250', reason: 'New prices' })
    assert.deepEqual(await stored(), [{ key: 'CALL_PRICE_PAISE', value: 350 }, { key: 'WELCOME_PAISE', value: 25000 }])
    assert.ok((await text('/pricing')).includes('₹3.50'))
    assert.ok((await text('/app/billing', a.cookie)).includes('₹3.50'))
    const b = await t.business('bravo')
    assert.equal((await t.one('select sum(amount_paise)::int as paise from wallet_entries where workspace_id = $1', [b.id])).paise, 25000)
    const entry = await t.one('select action, reason, before, after from platform_audit order by id desc limit 1')
    assert.deepEqual([entry.action, entry.reason, entry.before, entry.after], ['settings.changed', 'New prices', {}, { CALL_PRICE_PAISE: 350, WELCOME_PAISE: 25000 }])
  })

  test('the daily limit of test messages is read from here', async () => {
    await t.submit(await form(), owner, { price: '3.50', welcome: '250', testMessages: '0', reason: 'Stop tests' })
    const answer = await t.request('/api/agent-test', { method: 'POST', cookie: a.cookie, body: { agentId: a.callerId, use: 'draft', messages: [{ role: 'user', content: 'Hello' }] } })
    assert.match(answer.text, /used up/)
  })

  test('an emptied box goes back to the server’s own setting', async () => {
    await t.submit(await form(), owner, { price: '', welcome: '', testMessages: '', reason: 'Back to normal' })
    assert.deepEqual(await stored(), [])
  })
})
