// Free trials share a small part of the lines and minutes, so they cannot stop calls for paying businesses.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b, c
before(
  async () => {
    // Empty values mean the real defaults; the harness gives the other tests room to spare.
    t = await start({ TRIAL_MAX_CONCURRENT: '', TRIAL_TOTAL_MAX_CONCURRENT: '2', TRIAL_TOTAL_DAILY_MINUTES: '30' })
    ;[a, b, c] = [await t.business('alpha'), await t.business('beta'), await t.business('gamma')]
  },
  { timeout: 180_000 },
)
after(() => t.stop())

const clear = () => t.db.query('delete from calls; delete from usage_events')
const pay = (who, paise, kind = 'payment') =>
  t.db.query(`insert into wallet_entries (workspace_id, amount_paise, kind, ref) values ($1, $2, $3, gen_random_uuid()::text)`, [who.id, paise, kind])
/** Tries to start a call and says what was refused, or '' when a call was recorded. */
async function attempt(who) {
  const count = async () => (await t.rows('select id from calls where workspace_id = $1', [who.id])).length
  const earlier = await count()
  const { json } = await t.request('/api/live-call', { method: 'POST', cookie: who.cookie, body: { action: 'offer', callerId: who.callerId, sdp: 'x', type: 'offer' } })
  return (await count()) > earlier ? '' : JSON.stringify(json)
}

test('a free trial has one call at a time; a business that paid can have more', async () => {
  await clear()
  await t.savedCall(a)
  assert.match(await attempt(a), /already has 1 call running/)
  await pay(a, 10000)
  assert.equal(await attempt(a), '')
  await pay(a, -10000, 'payment_cancelled')
})

test('free trials together hold only their share of the lines', async () => {
  await clear()
  await t.savedCall(a)
  await t.savedCall(b)
  assert.match(await attempt(c), /Free trial lines are busy/)
  await pay(c, 10000)
  assert.equal(await attempt(c), '')
  await pay(c, -10000, 'payment_cancelled')
  await clear()
  await t.savedCall(a)
  await t.savedCall(b)
  assert.match(await attempt(c), /Free trial lines are busy/, 'a cancelled payment counts as not paid')
})

test('free trials together use only their share of the day’s minutes', async () => {
  await clear()
  await t.db.query(`insert into usage_events (workspace_id, session_id, seconds, started_at) values ($1, gen_random_uuid()::text, 1800, now())`, [a.id])
  assert.match(await attempt(b), /Free trial calls are used up/)
  await pay(b, 10000)
  assert.equal(await attempt(b), '')
})
