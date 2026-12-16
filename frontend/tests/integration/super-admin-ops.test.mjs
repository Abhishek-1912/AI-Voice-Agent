// The Super Admin's money, calls and system health screens.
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

const get = (url, who = owner) => t.request(url, { cookie: who.cookie })

describe('super admin operations', { timeout: 300_000 }, () => {
  test('billing shows each wallet balance and what was added lately', async () => {
    const text = (await get('/admin/payments')).text
    assert.ok(text.includes('Wallet balances') && text.includes('Biz alpha') && text.includes('₹100'))
  })

  test('calls show states and reasons for every business, never who was called or what was said', async () => {
    await t.savedCall(a, { contact: 'Secret Caller', phone: '+919876500002', state: 'COMPLETED' })
    await t.savedCall(a, { contact: 'Other Secret', state: 'FAILED' })
    await t.db.query(`update calls set state_reason = 'speech provider error' where state = 'FAILED'`)
    const text = (await get('/admin/calls')).text
    assert.ok(text.includes('speech provider error') && text.includes('Biz alpha'))
    assert.ok(!text.includes('Secret Caller') && !text.includes('Other Secret') && !text.includes('9876500002'))
    assert.equal((await get('/admin/calls', a)).status, 404)
  })

  test('the overview counts AI employees and failed calls', async () => {
    const text = (await get('/admin')).text
    assert.ok(text.includes('AI employees') && text.includes('Failed calls this month'))
  })

  test('health shows each part and the providers, without any key', async () => {
    const text = (await get('/admin/health')).text
    for (const part of ['Database', 'Voice service', 'Redis', 'Background jobs', 'sarvam', 'Key set']) assert.ok(text.includes(part), part)
    assert.ok(!text.includes('test-only'))
    assert.equal((await get('/admin/health', a)).status, 404)
  })
})
