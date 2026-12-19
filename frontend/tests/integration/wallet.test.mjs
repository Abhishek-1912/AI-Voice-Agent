// The rupee wallet: a balance for each business, filled by recorded payments and used up by calls.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, owner, a, b
const today = new Date().toISOString().slice(0, 10)

before(
  async () => {
    // Calls cost 6 rupees a minute here; the other tests run with charging off.
    t = await start({ OWNER_USER_ID: 'product-owner', CALL_PRICE_PAISE: '600' })
    a = await t.business('alpha')
    b = await t.business('beta')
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

const balance = async (who) => Number((await t.one('select coalesce(sum(amount_paise), 0) as sum from wallet_entries where workspace_id = $1', [who.id])).sum)
const entries = (who) => t.rows('select * from wallet_entries where workspace_id = $1 order by id', [who.id])
const setBalance = async (who, paise) => {
  const now = await balance(who)
  if (paise !== now) await t.db.query(`insert into wallet_entries (workspace_id, amount_paise, kind, ref) values ($1, $2, 'credit', gen_random_uuid()::text)`, [who.id, paise - now])
}
const createCall = (who) => t.request('/api/live-call', { method: 'POST', cookie: who.cookie, body: { action: 'offer', callerId: who.callerId, sdp: 'x', type: 'offer' } })
const lastCall = (who) => t.one('select * from calls where workspace_id = $1 order by id desc limit 1', [who.id])
async function formWith(page, who, ...parts) {
  const found = (await t.forms(page, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${page}`)
  return found
}

describe('rupee wallet', { timeout: 300_000 }, () => {
  test('the public pages say what the wallet really does', async () => {
    for (const page of ['/', '/terms', '/refund']) {
      const text = (await t.request(page)).text.replaceAll('<!-- -->', '')
      assert.doesNotMatch(text, /nothing is (billed|charged)/i, page)
      assert.match(text, /₹100[^.]*credit/, page)
      assert.match(text, /₹6 a minute/, page)
    }
  })

  test('a new business starts with 100 rupees of free credit, once', async () => {
    const rows = await entries(a)
    assert.deepEqual(rows.map((r) => [r.kind, r.amount_paise]), [['welcome', 10000]])
    await t.request('/app', { cookie: a.cookie })
    assert.equal((await entries(a)).length, 1)
  })

  // Puts someone else in charge of a person's first business and takes the person out, as "Team" allows.
  const handOver = async (userId) => {
    const { id } = await t.one('select workspace_id as id from memberships where user_id = $1', [userId])
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, [id, b.userId])
    await t.db.query('delete from memberships where workspace_id = $1 and user_id = $2', [id, userId])
  }
  const welcomes = async (userId) =>
    (await t.rows(`select e.* from wallet_entries e join memberships m on m.workspace_id = e.workspace_id where m.user_id = $1 and e.kind = 'welcome'`, [userId])).length

  test('leaving a business and starting a new one gives no second free credit', async () => {
    const who = await t.person('leaver')
    await t.request('/app', { cookie: who.cookie })
    assert.equal(await welcomes(who.userId), 1)
    await handOver(who.userId)
    await t.request('/app', { cookie: who.cookie })
    const { id } = await t.one('select workspace_id as id from memberships where user_id = $1', [who.userId])
    assert.equal(await balance({ id }), 0)
  })

  test('deleting the account and signing up again with the same email gives no second free credit', async () => {
    const who = await t.person('returner')
    await t.request('/app', { cookie: who.cookie })
    await handOver(who.userId)
    await t.submit(await formWith('/account', who, 'name="password"'), who, { password: who.password })
    assert.equal((await t.rows('select 1 from "user" where id = $1', [who.userId])).length, 0)

    const body = { email: who.email.toUpperCase(), password: who.password, name: 'returner', businessName: 'Again', callbackURL: '/app' }
    const sent = t.mail().length
    await t.request('/api/auth/sign-up/email', { method: 'POST', body })
    const message = await t.waitFor(async () => t.mail().slice(sent).find((m) => m.to === who.email), 'the second confirmation mail')
    const { cookies } = await t.request(t.linkIn(message))
    await t.request('/app', { cookie: cookies })
    const { id } = await t.one('select m.workspace_id as id from memberships m join "user" u on u.id = m.user_id where u.email = $1', [who.email])
    assert.equal(await balance({ id }), 0)
  })

  test('a recorded payment adds to the balance and cancelling it takes the money back', async () => {
    const form = await formWith('/admin/payments', owner, 'name="amount"')
    const values = { business: String(a.id), amount: '500', paidOn: today, method: 'upi', reference: '' }
    await t.submit(form, a, values)
    assert.equal(await balance(a), 10000)
    await t.submit(form, owner, values)
    assert.equal(await balance(a), 60000)
    const cancel = await formWith('/admin/payments', owner, 'Cancel payment')
    await t.submit(cancel, owner, { reason: 'x' })
    assert.equal(await balance(a), 10000)
    await t.submit(cancel, owner, { reason: 'x' })
    assert.equal(await balance(a), 10000)
    assert.deepEqual((await entries(a)).map((r) => r.kind), ['welcome', 'payment', 'payment_cancelled'])
  })

  test('the owner can give free credit with a note; nobody else can', async () => {
    const form = await formWith(`/admin/businesses/${a.id}`, owner, 'Give free credit')
    await t.submit(form, a, { business: String(a.id), amount: '50', reason: 'sorry' })
    assert.equal(await balance(a), 10000)
    await t.submit(form, owner, { business: String(a.id), amount: '-5', reason: '' })
    assert.equal(await balance(a), 10000)
    await t.submit(form, owner, { business: String(a.id), amount: '50', reason: 'sorry' })
    assert.equal(await balance(a), 15000)
    assert.equal((await entries(a)).at(-1).note, 'sorry')
  })

  test('a call is charged once for its seconds, however often it is reported', async () => {
    await setBalance(a, 10000)
    const row = await t.savedCall(a)
    const event = t.endedEvent(a, row, { seconds: 90 })
    await Promise.all([t.report(event), t.report(event), t.report(event)])
    await t.finished(row.id)
    assert.equal(await balance(a), 10000 - 900)
    await t.report(event)
    assert.equal(await balance(a), 10000 - 900)
    await t.report({ ...event, seconds: 120 })
    assert.equal(await balance(a), 10000 - 900)
    const charges = (await entries(a)).filter((r) => r.kind === 'call')
    assert.deepEqual(charges.map((r) => [r.ref, r.amount_paise]), [[row.session_id, -900]])
    // The call itself shows what it cost, in rupees.
    assert.equal(Number((await t.one(`select cost from calls where id = $1`, [row.id])).cost), 9)
  })

  test('a guess about a lost call is charged, and the real report then corrects the charge upwards', async () => {
    await setBalance(a, 10000)
    const row = await t.savedCall(a)
    await t.report(t.endedEvent(a, row, { state: 'FAILED', reason: 'voice worker lost', seconds: 30 }))
    assert.equal(await balance(a), 10000 - 300)
    await t.report(t.endedEvent(a, row, { seconds: 90 }))
    assert.equal(await balance(a), 10000 - 900)
    assert.equal((await entries(a)).filter((r) => r.kind === 'call' && r.ref === row.session_id).length, 1)
    assert.equal(Number((await t.one(`select cost from calls where id = $1`, [row.id])).cost), 9)
  })

  test('a call that never connected costs nothing', async () => {
    await setBalance(a, 10000)
    const row = await t.savedCall(a)
    await t.report(t.endedEvent(a, row, { state: 'FAILED', startedAt: null, seconds: 0, lines: [] }))
    assert.equal(await balance(a), 10000)
  })

  test('a call is limited to what the balance can pay for, and running calls hold their share', async () => {
    await setBalance(a, 1500)
    const first = await createCall(a)
    assert.doesNotMatch(JSON.stringify(first.json), /wallet/i)
    assert.equal((await lastCall(a)).max_seconds, 150)
    const second = await createCall(a)
    assert.match(JSON.stringify(second.json), /wallet/i)
  })

  test('with no balance left a new call is refused and says why', async () => {
    await setBalance(b, 0)
    const before = (await t.rows('select id from calls where workspace_id = $1', [b.id])).length
    const refused = await createCall(b)
    assert.match(JSON.stringify(refused.json), /wallet/i)
    assert.equal((await t.rows('select id from calls where workspace_id = $1', [b.id])).length, before)
    await setBalance(b, 10000)
    assert.doesNotMatch(JSON.stringify((await createCall(b)).json), /wallet/i)
  })

  test('a business with its own price of zero is not charged', async () => {
    await t.db.query('update workspaces set price_paise_per_minute = 0 where id = $1', [b.id])
    await setBalance(b, 0)
    const row = await t.savedCall(b)
    await t.report(t.endedEvent(b, row, { seconds: 60 }))
    await t.finished(row.id)
    assert.equal(await balance(b), 0)
    assert.doesNotMatch(JSON.stringify((await createCall(b)).json), /wallet/i)
    await t.db.query('update workspaces set price_paise_per_minute = null where id = $1', [b.id])
  })

  test('the owner can set a business’s own price, and only the owner', async () => {
    const form = await formWith(`/admin/businesses/${a.id}`, owner, 'name="price"')
    await t.submit(form, a, { business: String(a.id), price: '3', reason: 'x' })
    assert.equal((await t.one('select price_paise_per_minute as p from workspaces where id = $1', [a.id])).p, null)
    await t.submit(form, owner, { business: String(a.id), price: '3.50', reason: 'x' })
    assert.equal((await t.one('select price_paise_per_minute as p from workspaces where id = $1', [a.id])).p, 350)
    await t.submit(form, owner, { business: String(a.id), price: 'cheap', reason: 'x' })
    assert.equal((await t.one('select price_paise_per_minute as p from workspaces where id = $1', [a.id])).p, 350)
    await t.submit(form, owner, { business: String(a.id), price: '', reason: 'x' })
    assert.equal((await t.one('select price_paise_per_minute as p from workspaces where id = $1', [a.id])).p, null)
  })

  test('owners and admins see the balance, price and history; the history shows no call words', async () => {
    await setBalance(a, 12345)
    const page = (await t.request('/app/billing', { cookie: a.cookie })).text
    assert.ok(page.includes('₹123.45'), 'balance')
    assert.ok(page.includes('₹6'), 'price')
    assert.doesNotMatch(page, /Ravi here/)
    const detail = (await t.request(`/admin/businesses/${a.id}`, { cookie: owner.cookie })).text
    assert.ok(detail.includes('₹123.45'))
  })

  test('the wallet stays after a business is deleted, without its name', async () => {
    const before = (await t.rows('select id from wallet_entries where workspace_id = $1', [b.id])).length
    assert.ok(before > 0)
    await t.db.query('delete from workspaces where id = $1', [b.id])
    assert.equal((await t.rows('select id from wallet_entries where workspace_id = $1', [b.id])).length, before)
  })
})
