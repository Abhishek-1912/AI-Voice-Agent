// The Super Admin's businesses and users: finding them, and disabling a person.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, owner, a, b
before(
  async () => {
    t = await start({ OWNER_USER_ID: 'product-owner' })
    a = await t.business('alpha')
    b = await t.business('bravo')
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

const page = async (url, who = owner) => (await t.request(url, { cookie: who.cookie })).text
const signIn = (who) => t.request('/api/auth/sign-in/email', { method: 'POST', body: { email: who.email, password: who.password } })
const formFor = async (url, part) => {
  const found = (await t.forms(url, owner)).find((form) => form.html.includes(part))
  assert.ok(found, `no form with ${part}`)
  return found
}

describe('super admin businesses and users', { timeout: 300_000 }, () => {
  test('businesses are found by name or owner email, and by status', async () => {
    let list = await page('/admin/businesses?q=alph')
    assert.ok(list.includes('Biz alpha') && !list.includes('Biz bravo'))
    list = await page(`/admin/businesses?q=${encodeURIComponent(b.email)}`)
    assert.ok(list.includes('Biz bravo') && !list.includes('Biz alpha'))
    await t.db.query('update workspaces set blocked_at = now() where id = $1', [b.id])
    list = await page('/admin/businesses?status=suspended')
    assert.ok(list.includes('Biz bravo') && !list.includes('Biz alpha'))
    assert.ok((await page('/admin/businesses?q=%25')).includes('No businesses'))
  })

  test('the user list shows each person’s businesses and roles, to the product owner only', async () => {
    const list = await page(`/admin/users?q=${encodeURIComponent(a.email)}`)
    assert.ok(list.includes(a.email) && list.includes('Biz alpha') && list.includes('owner') && !list.includes(b.email))
    assert.equal((await t.request('/admin/users', { cookie: a.cookie })).status, 404)
  })

  test('a disabled person is signed out and cannot sign in, until enabled again', async () => {
    const url = `/admin/users?q=${encodeURIComponent(a.email)}`
    const form = await formFor(url, 'Disable')
    await t.submit(form, b, { reason: 'x' })
    await t.submit(form, owner, { reason: ' ' })
    assert.equal((await signIn(a)).status, 200)

    await t.submit(form, owner, { reason: 'Abuse' })
    assert.equal((await t.request('/api/auth/get-session', { cookie: a.cookie })).json, null)
    const refused = await signIn(a)
    assert.notEqual(refused.status, 200)
    assert.match(refused.text, /disabled/)
    const entry = await t.one('select action, reason, after from platform_audit order by id desc limit 1')
    assert.deepEqual([entry.action, entry.reason, entry.after], ['user.disabled', 'Abuse', { userId: a.userId }])

    await t.submit(await formFor(url, 'Enable'), owner, { reason: 'Sorted out' })
    assert.equal((await signIn(a)).status, 200)
  })

  test('the product owner cannot disable their own account', async () => {
    const list = await page(`/admin/users?q=${encodeURIComponent(owner.email)}`)
    assert.ok(list.includes(owner.email) && !/name="user" value="product-owner"/.test(list))
  })
})
