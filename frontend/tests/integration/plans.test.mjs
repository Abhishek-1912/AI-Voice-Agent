// The free plan as agreed: 60 minutes a day, 10 minutes a call, 6 calls at once, and only connected time counted.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { start } from './harness.mjs'

let t, a
before(
  async () => {
    t = await start({ TOTAL_DAILY_MINUTES: '1000' })
    a = await t.business('alpha')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const offer = (who) => t.request('/api/live-call', { method: 'POST', cookie: who.cookie, body: { action: 'offer', callerId: who.callerId, sdp: 'x' } })
const running = async (who, n) => {
  for (let i = 0; i < n; i++) await t.savedCall(who, { state: 'ACTIVE', status: 'In progress', max_seconds: 600 })
}
const clear = (who) => t.rows(`delete from calls where workspace_id = $1`, [who.id])

test('a seventh call at once is refused on the free plan', { timeout: 60_000 }, async () => {
  await running(a, 6)
  const refused = await offer(a)
  assert.equal(refused.status, 429)
  assert.match(refused.text, /6 calls running/)
  await clear(a)
})

test('only two calls can be waiting to connect', { timeout: 60_000 }, async () => {
  for (let i = 0; i < 2; i++) await t.savedCall(a, { state: 'RINGING', status: 'Ringing', max_seconds: 600 })
  const refused = await offer(a)
  assert.equal(refused.status, 429)
  assert.match(refused.text, /still connecting/)
  await clear(a)
})

test('a business on the growth plan is not held at six', { timeout: 60_000 }, async () => {
  await t.rows(`update workspaces set plan = 'growth' where id = $1`, [a.id])
  await t.rows(`update workspaces set max_concurrent = null where id = $1`, [a.id])
  await running(a, 6)
  const answer = await offer(a)
  // Refused only by the servers' own limit or the made-up offer, never by the plan.
  assert.doesNotMatch(answer.text, /calls running/)
  await clear(a)
  await assert.rejects(t.rows(`update workspaces set plan = 'platinum' where id = $1`, [a.id]))
  await t.rows(`update workspaces set plan = 'free' where id = $1`, [a.id])
})

test('time set aside for a call is given back when it ends, and only connected time is counted', { timeout: 100_000 }, async () => {
  // Eleven minutes a day: room for one full call and one minute more.
  await t.rows(`update workspaces set daily_minutes = 11 where id = $1`, [a.id])
  const first = t.call(a, { hold: 5 })
  const { callId } = await first.started
  assert.equal((await t.one('select max_seconds from calls where id = $1', [callId])).max_seconds, 600)
  await first.left
  const ended = await t.finished(callId)
  const used = await t.one('select seconds from usage_events where session_id = $1', [ended.session_id])
  assert.equal(used.seconds, ended.duration_sec)
  assert.ok(used.seconds >= 3 && used.seconds < 60, `seconds charged: ${used.seconds}`)
  const second = t.call(a, { hold: 2 })
  const next = await second.started
  // All ten minutes again: the first call gave back what it did not use.
  assert.equal((await t.one('select max_seconds from calls where id = $1', [next.callId])).max_seconds, 600)
  await second.left
  await t.finished(next.callId)
})
