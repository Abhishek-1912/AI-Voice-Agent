// The product owner's dashboard: who may open it, blocking a business, plans and recorded payments.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, owner, a
const pages = ['/admin', '/admin/businesses', '/admin/payments', '/admin/demos']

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

/** The app knows its owner by account id, set before it starts, so give this account that id. */
async function becomeProductOwner(who) {
  await t.db.query(`update "user" set email = 'moving-' || email where id = $1`, [who.userId])
  await t.db.query(
    `insert into "user" select (jsonb_populate_record(u, jsonb_build_object('id', 'product-owner', 'email', $2::text, 'twoFactorEnabled', true))).* from "user" u where id = $1`,
    [who.userId, who.email],
  )
  for (const table of ['account', 'session']) await t.db.query(`update "${table}" set "userId" = 'product-owner' where "userId" = $1`, [who.userId])
  await t.db.query(`delete from "user" where id = $1`, [who.userId])
  who.userId = 'product-owner'
}

async function formWith(page, who, ...parts) {
  const found = (await t.forms(page, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${page}`)
  return found
}
const business = () => t.one('select * from workspaces where id = $1', [a.id])
const payments = () => t.rows('select * from payments order by id')
const createCall = () => t.request('/api/live-call', { method: 'POST', cookie: a.cookie, body: { action: 'offer', callerId: a.callerId, sdp: 'x', type: 'offer' } })

describe('owner dashboard', { timeout: 300_000 }, () => {
  test('only the product owner can open any of its pages', async () => {
    for (const page of [...pages, `/admin/businesses/${a.id}`]) {
      assert.equal((await t.request(page, { cookie: owner.cookie })).status, 200, page)
      assert.equal((await t.request(page, { cookie: a.cookie })).status, 404, page)
      assert.match((await t.request(page)).location ?? '', /\/login/, page)
    }
  })

  test('the list and the detail page show numbers, not the business’s customers', async () => {
    await t.db.query(`insert into leads (workspace_id, name, phone) values ($1, 'Secret Customer', '+919876500001')`, [a.id])
    await t.savedCall(a, { contact: 'Secret Caller', state: 'COMPLETED' })
    const list = (await t.request('/admin/businesses', { cookie: owner.cookie })).text
    assert.ok(list.includes('Biz alpha') && list.includes(a.email))
    const detail = (await t.request(`/admin/businesses/${a.id}`, { cookie: owner.cookie })).text
    for (const page of [list, detail]) assert.ok(!page.includes('Secret Customer') && !page.includes('Secret Caller') && !page.includes('9876500001'))
  })

  test('the owner can change a plan; a forged request from a business cannot', async () => {
    const form = await formWith(`/admin/businesses/${a.id}`, owner, 'name="plan"')
    await t.submit(form, a, { plan: 'enterprise', reason: 'x' })
    assert.equal((await business()).plan, 'free')
    await t.submit(form, owner, { plan: 'growth', reason: 'x' })
    assert.equal((await business()).plan, 'growth')
    await t.submit(form, owner, { plan: 'platinum', reason: 'x' })
    assert.equal((await business()).plan, 'growth')
  })

  test('a blocked business cannot start a call until it is unblocked', async () => {
    const block = await formWith(`/admin/businesses/${a.id}`, owner, 'Suspend this business')
    await t.submit(block, a, { reason: 'x' })
    assert.equal((await business()).blocked_at, null)
    await t.submit(block, owner, { reason: 'x' })
    assert.ok((await business()).blocked_at)

    const refused = await createCall()
    assert.match(JSON.stringify(refused.json), /Calls are paused/)
    assert.match((await t.request('/app', { cookie: a.cookie })).text, /Calls are paused/)

    await t.submit(await formWith(`/admin/businesses/${a.id}`, owner, 'Reactivate this business'), owner, { reason: 'x' })
    assert.equal((await business()).blocked_at, null)
    assert.doesNotMatch(JSON.stringify((await createCall()).json), /Calls are paused/)
  })

  test('payments are recorded, counted as revenue, cancelled without being erased, and outlive the business', async () => {
    const form = await formWith('/admin/payments', owner, 'name="amount"')
    const values = { business: String(a.id), amount: '1,500.50', paidOn: new Date().toISOString().slice(0, 10), method: 'upi', reference: 'UPI 42' }
    await t.submit(form, a, values)
    await t.submit(form, owner, { ...values, amount: '-10' })
    await t.submit(form, owner, { ...values, method: 'gold' })
    await t.submit(form, owner, { ...values, business: '999999' })
    assert.equal((await payments()).length, 0)

    await t.submit(form, owner, values)
    const [saved] = await payments()
    assert.deepEqual([saved.workspace_id, saved.amount_paise, saved.method, saved.provider, saved.voided_at], [a.id, 150050, 'upi', 'manual', null])
    assert.ok((await t.request('/admin', { cookie: owner.cookie })).text.includes('₹1,500.50'))

    const cancel = await formWith('/admin/payments', owner, 'Cancel payment')
    await t.submit(cancel, a, { reason: 'x' })
    assert.equal((await payments())[0].voided_at, null)
    await t.submit(cancel, owner, { reason: 'x' })
    assert.ok((await payments())[0].voided_at)
    assert.ok(!(await t.request('/admin', { cookie: owner.cookie })).text.includes('₹1,500.50'))

    await t.db.query('delete from workspaces where id = $1', [a.id])
    assert.equal((await payments()).length, 1)
    assert.ok((await t.request('/admin/payments', { cookie: owner.cookie })).text.includes(`Deleted business ${a.id}`))
  })
})
