// The email an owner gets once when the wallet is nearly empty: under 10 minutes of calls at the business price.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, free
before(
  async () => {
    t = await start({ CALL_PRICE_PAISE: '600' })
    a = await t.business('lowbal')
    free = await t.business('freebiz')
    await t.db.query('update workspaces set price_paise_per_minute = 0 where id = $1', [free.id])
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const balance = async (who) => Number((await t.one('select coalesce(sum(amount_paise), 0) as sum from wallet_entries where workspace_id = $1', [who.id])).sum)
const setBalance = async (who, paise) => {
  const now = await balance(who)
  if (paise !== now) await t.db.query(`insert into wallet_entries (workspace_id, amount_paise, kind, ref) values ($1, $2, 'credit', gen_random_uuid()::text)`, [who.id, paise - now])
}
const lowMails = () => t.mail().filter((m) => m.subject.startsWith('Low wallet balance'))
/** A one minute call, which costs 600 paise. */
async function minuteCall(who) {
  const row = await t.savedCall(who)
  assert.equal((await t.report(t.endedEvent(who, row, { seconds: 60 }))).status, 200)
  await t.finished(row.id)
}
const sent = () => t.waitFor(async () => !(await t.rows(`select 1 from jobs where status in ('queued', 'running')`)).length, 'the jobs', 30_000)

describe('low wallet balance email', { timeout: 300_000 }, () => {
  test('a call that leaves plenty of balance sends nothing', async () => {
    await setBalance(a, 7000)
    await minuteCall(a)
    await sent()
    assert.equal(lowMails().length, 0)
  })

  test('the call that takes the balance under 10 minutes emails the owner once, with no words from the call', async () => {
    await minuteCall(a)
    await sent()
    assert.equal(await balance(a), 5800)
    const [mail] = lowMails()
    assert.equal(lowMails().length, 1)
    assert.equal(mail.to, a.email)
    assert.equal(mail.subject, 'Low wallet balance: Biz lowbal')
    assert.match(mail.text, /₹58/)
    assert.match(mail.text, /about 9 minutes/)
    assert.match(mail.text, /\/app\/billing/)
    assert.doesNotMatch(mail.text + mail.subject, /Ravi|five pm/i)
  })

  test('more calls while the balance stays low send no more email', async () => {
    await minuteCall(a)
    await minuteCall(a)
    await sent()
    assert.equal(lowMails().length, 1)
  })

  test('after a top-up the next call resets it, and a second dip emails again', async () => {
    await setBalance(a, 20000)
    await minuteCall(a)
    await setBalance(a, 6300)
    await minuteCall(a)
    await sent()
    assert.equal(lowMails().length, 2)
  })

  test('a business that calls for free is never told its balance is low', async () => {
    await setBalance(free, 0)
    await minuteCall(free)
    await sent()
    assert.equal(lowMails().filter((m) => m.to === free.email).length, 0)
  })

  test('a call that never connected sends nothing', async () => {
    await setBalance(free, 0)
    await t.db.query('update workspaces set price_paise_per_minute = null where id = $1', [free.id])
    const row = await t.savedCall(free)
    await t.report(t.endedEvent(free, row, { state: 'FAILED', startedAt: null, seconds: 0, lines: [] }))
    await sent()
    assert.equal(lowMails().filter((m) => m.to === free.email).length, 0)
  })
})
