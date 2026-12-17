// The Super Admin: two-step login, the audit record, and what suspending a business stops.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, owner, a
before(
  async () => {
    t = await start({ OWNER_USER_ID: 'product-owner' })
    a = await t.business('alpha')
    owner = await t.person('boss')
    await becomeProductOwner(owner)
  },
  { timeout: 120_000 },
)
after(() => t.stop())

async function becomeProductOwner(who) {
  await t.db.query(`update "user" set email = 'moving-' || email where id = $1`, [who.userId])
  await t.db.query(
    `insert into "user" select (jsonb_populate_record(u, jsonb_build_object('id', 'product-owner', 'email', $2::text))).* from "user" u where id = $1`,
    [who.userId, who.email],
  )
  for (const table of ['account', 'session']) await t.db.query(`update "${table}" set "userId" = 'product-owner' where "userId" = $1`, [who.userId])
  await t.db.query(`update account set "accountId" = 'product-owner' where "userId" = 'product-owner'`)
  await t.db.query(`delete from "user" where id = $1`, [who.userId])
  who.userId = 'product-owner'
}

/** The six digits an authenticator app would show for an otpauth link. */
function code(uri) {
  const bits = [...new URL(uri).searchParams.get('secret').toUpperCase()].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const hash = createHmac('sha1', key).update(counter).digest()
  const at = hash[hash.length - 1] & 15
  return String((hash.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

const post = (url, cookie, body) => t.request(url, { method: 'POST', cookie, body })
const signIn = (who) => t.request('/api/auth/sign-in/email', { method: 'POST', body: { email: who.email, password: who.password } })
async function formWith(page, who, ...parts) {
  const found = (await t.forms(page, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${page}`)
  return found
}
const audit = () => t.rows('select * from platform_audit order by id')

describe('super admin safety', { timeout: 300_000 }, () => {
  test('the admin pages stay closed until two-step login is on', async () => {
    const answer = await t.request('/admin', { cookie: owner.cookie })
    assert.match(answer.location ?? answer.text, /two-step/)
    assert.equal((await t.request('/account/two-step', { cookie: owner.cookie })).status, 200)
  })

  test('turning it on signs out older sessions, and the next sign-in needs a code', async () => {
    const older = (await signIn(owner)).cookies
    const enabled = await post('/api/auth/two-factor/enable', owner.cookie, { password: owner.password })
    assert.equal(enabled.status, 200, enabled.text)
    const verified = await post('/api/auth/two-factor/verify-totp', owner.cookie, { code: code(enabled.json.totpURI) })
    assert.equal(verified.status, 200, verified.text)
    owner.cookie = verified.cookies
    assert.equal((await t.request('/admin', { cookie: owner.cookie })).status, 200)
    assert.equal((await t.request('/api/auth/get-session', { cookie: older })).json, null)

    const again = await signIn(owner)
    assert.equal(again.json.twoFactorRedirect, true)
    const wrong = await post('/api/auth/two-factor/verify-totp', again.cookies, { code: '000000' })
    assert.notEqual(wrong.status, 200)
    const right = await post('/api/auth/two-factor/verify-totp', again.cookies, { code: code(enabled.json.totpURI) })
    assert.equal(right.status, 200, right.text)
    assert.equal((await t.request('/admin', { cookie: right.cookies })).status, 200)
  })

  test('a suspension needs a reason, is recorded with who did it, and stops what costs money or sends', async () => {
    const page = `/admin/businesses/${a.id}`
    const form = await formWith(page, owner, 'name="blocked"')
    await t.submit(form, owner, { reason: '  ' })
    assert.equal((await t.one('select blocked_at from workspaces where id = $1', [a.id])).blocked_at, null)
    assert.equal((await audit()).length, 0)

    await t.submit(form, owner, { reason: 'Unpaid bill' })
    const after = await t.one('select blocked_at, blocked_reason from workspaces where id = $1', [a.id])
    assert.ok(after.blocked_at)
    assert.equal(after.blocked_reason, 'Unpaid bill')
    const [entry] = await audit()
    assert.deepEqual([entry.actor_id, entry.actor_email, entry.action, entry.workspace_id, entry.reason], ['product-owner', owner.email, 'business.suspended', a.id, 'Unpaid bill'])

    const text = await post('/api/agent-test', a.cookie, { agentId: a.callerId, use: 'draft', messages: [{ role: 'user', content: 'Hello' }] })
    assert.match(text.text, /paused/i)
  })

  test('the audit record cannot be changed or removed', async () => {
    await assert.rejects(t.db.query(`update platform_audit set reason = 'other'`), /audit/)
    await assert.rejects(t.db.query('delete from platform_audit'), /audit/)
  })

  test('money and plan changes are recorded with before and after', async () => {
    const page = `/admin/businesses/${a.id}`
    await t.submit(await formWith(page, owner, 'name="plan"'), owner, { plan: 'growth', reason: 'Upgraded' })
    await t.submit(await formWith(page, owner, 'name="amount"'), owner, { amount: '50', reason: 'Goodwill' })
    const rows = (await audit()).slice(1)
    assert.deepEqual(rows.map((r) => r.action), ['business.plan_changed', 'wallet.credit_given'])
    assert.deepEqual([rows[0].before, rows[0].after], [{ plan: 'free' }, { plan: 'growth' }])
    assert.deepEqual(rows[1].after, { amountPaise: 5000 })
    const shown = (await t.request('/admin/audit', { cookie: owner.cookie })).text
    assert.ok(shown.includes('Goodwill') && shown.includes('Unpaid bill'))
    assert.equal((await t.request('/admin/audit', { cookie: a.cookie })).status, 404)
  })
})
