// Analytics: calls while the business was closed, the busiest hour, and people who called again.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b
before(
  async () => {
    t = await start()
    a = await t.business('patterns')
    b = await t.business('patterns-other')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const see = async (path, who = a) => {
  const page = await t.request(path, { cookie: who.cookie })
  assert.equal(page.status, 200, `${path} answered ${page.status}`)
  return page.text.replaceAll('<!-- -->', '')
}

// A moment in India, some days ago: the business is open 9:00 AM to 9:00 PM every day by default.
const call = (who, { phone, contact, time, daysAgo = 2, direction = 'Inbound', test = false }) =>
  t.db.query(
    `insert into calls (workspace_id, contact, phone, direction, status, outcome, is_test, started_at)
     values ($1, $2, $3, $4, 'Completed', 'Answered', $5,
       ((date_trunc('day', now() at time zone 'Asia/Kolkata') - make_interval(days => $6) + $7::time) at time zone 'Asia/Kolkata'))`,
    [who.id, contact, phone, direction, test, daysAgo, time],
  )

describe('call patterns', () => {
  before(async () => {
    await call(a, { phone: '9876543210', contact: 'Asha', time: '22:30' }) // closed
    await call(a, { phone: '+91 98765 43210', contact: 'Asha', time: '10:15' })
    await call(a, { phone: '9876543210', contact: 'Asha', time: '10:45', daysAgo: 3 })
    await call(a, { phone: '9000000001', contact: 'Ravi', time: '10:10' })
    await call(a, { phone: '9000000001', contact: 'Ravi', time: '10:20', test: true }) // a practice call
    await call(a, { phone: '9876543210', contact: 'Asha', time: '23:00', direction: 'Outbound' }) // we rang them
    await call(a, { phone: '9000000001', contact: 'Ravi', time: '10:30', daysAgo: 40 }) // too long ago
    await call(b, { phone: '9000000001', contact: 'Elsewhere', time: '23:30' })
    await call(b, { phone: '9000000001', contact: 'Elsewhere', time: '23:40' })
  })

  test('counts only real calls that came in, in the last 30 days', async () => {
    const page = await see('/app/analytics')
    assert.match(page, /data-total="after-hours"[^>]*>1</) // Asha at 10:30 PM
    assert.match(page, /of 4 calls that came in/) // 3 from Asha and 1 from Ravi
    assert.match(page, /data-total="busiest"[^>]*>10:00 AM</)
    assert.match(page, /3 calls in that hour of the day/)
  })

  test('lists the people who called again, whichever way the number was written', async () => {
    const page = await see('/app/analytics')
    const list = page.match(/data-total="repeat"[^>]*>([\s\S]*?)<\/ul>/)?.[1] ?? ''
    assert.match(list, /Asha/)
    assert.match(list, /3 calls/)
    assert.doesNotMatch(list, /Ravi|Elsewhere/) // one real call, one practice call, and another business
  })

  test('keeps each business to its own calls', async () => {
    const page = await see('/app/analytics', b)
    assert.match(page, /data-total="after-hours"[^>]*>2</)
    assert.match(page, /of 2 calls that came in/)
    assert.match(page, /Elsewhere/)
    assert.doesNotMatch(page, /Asha/)
  })

  test('a business closed on the day of a call sees it as after hours', async () => {
    // Close the weekday of "2 days ago": that day's calls (10:15 and 10:10 as well as 10:30 PM) now came while closed.
    await t.db.query(
      `update workspaces set closed_days = 1 << (extract(isodow from (now() at time zone 'Asia/Kolkata') - interval '2 days')::int - 1) where id = $1`,
      [a.id],
    )
    assert.match(await see('/app/analytics'), /data-total="after-hours"[^>]*>3</)
  })

  test('a new business with no calls sees zeros, not an error', async () => {
    const fresh = await t.business('patterns-empty')
    const page = await see('/app/analytics', fresh)
    assert.match(page, /data-total="after-hours"[^>]*>0</)
    assert.match(page, /No calls yet/)
    assert.match(page, /Nobody yet/)
  })
})
