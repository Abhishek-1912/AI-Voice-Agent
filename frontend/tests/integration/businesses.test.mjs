// One person running several businesses, as an agency does: adding them and seeing them together.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as businesses from '../../lib/businesses.ts'
import { start } from './harness.mjs'

let t, pool, other
before(
  async () => {
    t = await start()
    pool = new pg.Pool({ connectionString: t.databaseUrl })
    pool.on('error', () => {})
    other = await t.business('outsider')
  },
  { timeout: 120_000 },
)
after(async () => {
  await pool.end()
  await t.stop()
})

const count = async (sql, values) => Number((await t.one(sql, values)).n)
const join = (workspaceId, userId, role) => pool.query('insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)', [workspaceId, userId, role])

describe('adding a business', { timeout: 120_000 }, () => {
  test('the person owns it, it gets no free credit, and the activity record says so', async () => {
    const who = await t.business('adder')
    const made = await businesses.createBusiness(pool, who.userId, '  Sunrise Clinic ')
    assert.equal(made.ok, true, made.error)
    assert.equal((await t.one('select name from workspaces where id = $1', [made.id])).name, 'Sunrise Clinic')
    assert.equal((await t.one('select role from memberships where workspace_id = $1 and user_id = $2', [made.id, who.userId])).role, 'owner')
    assert.equal(await count('select count(*) as n from wallet_entries where workspace_id = $1', [made.id]), 0)
    assert.equal(await count('select count(*) as n from activity where workspace_id = $1', [made.id]), 1)
  })

  test('a name is needed, and it cannot be very long', async () => {
    const who = await t.business('names')
    assert.equal((await businesses.createBusiness(pool, who.userId, '   ')).ok, false)
    assert.equal((await businesses.createBusiness(pool, who.userId, 'x'.repeat(121))).ok, false)
  })

  test('one person can own ten and no more, even when pressed many times at once', async () => {
    const who = await t.business('many')
    const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => businesses.createBusiness(pool, who.userId, `Shop ${i}`)))
    assert.equal(tries.filter((r) => r.ok).length, 9)
    assert.equal(await count("select count(*) as n from memberships where user_id = $1 and role = 'owner'", [who.userId]), 10)
  })

  test('someone whose business was stopped cannot start another', async () => {
    const who = await t.business('stopped')
    await pool.query('update workspaces set blocked_at = now() where id = $1', [who.id])
    const made = await businesses.createBusiness(pool, who.userId, 'Fresh start')
    assert.equal(made.ok, false)
    assert.match(made.error, /support/)
  })
})

describe('seeing all businesses together', { timeout: 120_000 }, () => {
  test('only those the person owns or runs are listed, each with its own numbers', async () => {
    const who = await t.business('owner')
    const client = await t.business('client')
    const helper = await t.business('helped')
    await join(client.id, who.userId, 'admin')
    await join(helper.id, who.userId, 'member')
    await t.savedCall(client)
    await t.savedCall(client)
    await t.savedCall(client, { started: new Date(Date.now() - 40 * 86_400_000) })
    await t.savedCall(other)
    // A test call is a simulation and is not counted.
    const tried = await t.savedCall(client)
    await t.db.query('update calls set is_test = true where id = $1', [tried.id])

    const rows = await businesses.overview(pool, who.userId)
    assert.deepEqual(rows.map((r) => r.id).sort((x, y) => x - y), [who.id, client.id])
    const mine = rows.find((r) => r.id === who.id)
    const theirs = rows.find((r) => r.id === client.id)
    assert.equal(mine.calls, 0)
    assert.equal(theirs.calls, 2)
    assert.equal(theirs.role, 'admin')
    const balance = await count('select coalesce(sum(amount_paise), 0) as n from wallet_entries where workspace_id = $1', [client.id])
    assert.equal(theirs.balancePaise, balance)
  })
})

describe('the page', { timeout: 120_000 }, () => {
  test('a signed-out visitor is sent to sign in', async () => {
    const page = await t.request('/app/businesses')
    assert.equal(page.status, 307)
    assert.match(page.location, /\/login/)
  })

  test('adding one there makes it the business being worked in', async () => {
    const who = await t.business('form')
    const add = (await t.forms('/app/businesses', who)).find((f) => f.html.includes('name="businessName"'))
    const sent = await t.submit(add, who, { businessName: 'Second Branch' })
    assert.equal(sent.status, 303)
    assert.match(sent.location, /\/app\/business$/)
    const home = await t.request('/app/business', { cookie: `${who.cookie}; ${sent.cookies}` })
    assert.match(home.text, /value="Second Branch"/)

    const list = await t.request('/app/businesses', { cookie: who.cookie })
    assert.match(list.text, /Second Branch/)
    assert.match(list.text, /Biz form/)
    assert.doesNotMatch(list.text, /Biz outsider/)
  })

  test('the Open button switches to that business, and not to a stranger’s', async () => {
    const who = await t.business('switch')
    const made = await businesses.createBusiness(pool, who.userId, 'Other Shop')
    const open = (await t.forms('/app/businesses', who)).find((f) => f.fields.some(([k, v]) => k === 'workspaceId' && v === String(made.id)))
    const sent = await t.submit(open, who)
    assert.match(sent.cookies, new RegExp(`org=${made.id}`))
    const refused = await t.submit(open, who, { workspaceId: String(other.id) })
    assert.doesNotMatch(refused.cookies, /org=/)
  })
})
