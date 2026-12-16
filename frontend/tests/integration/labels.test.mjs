// A call made in the browser is a simulation: it is labelled TEST MODE and never counted as a real call.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, lead
before(
  async () => {
    t = await start()
    a = await t.business('labels')
    lead = await t.one(`insert into leads (workspace_id, name, phone, consent) values ($1, 'Ravi', '+919000000009', 'Verified') returning id`, [a.id])
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const page = async (path) => (await t.request(path, { cookie: a.cookie })).text
const total = (html, name) => html.match(new RegExp(`data-total="${name}"[^>]*>([^<]*)<`))?.[1]
const saved = (test, seconds) =>
  t.db.query(
    `insert into calls (workspace_id, session_id, state, contact, phone, direction, agent, status, outcome, duration_sec, is_test, qualified, handoff_reason)
     values ($1, $2, 'COMPLETED', 'x', '—', 'Inbound', 'x', 'Completed', 'x', $3, $4, true, 'asked for a person')`,
    [a.id, randomUUID(), seconds, test],
  )

describe('test calls', { timeout: 200_000 }, () => {
  test('a browser call to a lead is a test call, and the booking email says so', async () => {
    const browser = t.call(a, { leadId: lead.id, mode: 'close', hold: 3 })
    const { callId } = await browser.started
    await browser.left
    const call = await t.finished(callId)
    assert.deepEqual([call.is_test, call.direction, call.channel], [true, 'Outbound', 'browser'])
    const mail = await t.waitFor(async () => t.mail().find((m) => m.subject.startsWith('New appointment')), 'the booking email')
    assert.match(mail.text, /TEST MODE/)
  })

  test('the calls page and the page for calling a lead say TEST MODE', async () => {
    assert.match(await page('/app/calls'), /TEST MODE/)
    assert.match(await page(`/app/leads/${lead.id}/call`), /TEST MODE/)
  })

  test('the overview and analytics count only real calls, and say how many were tests', async () => {
    await t.db.query('delete from calls where workspace_id = $1', [a.id])
    await saved(false, 60)
    await saved(true, 600)
    await saved(true, 600)
    for (const path of ['/app', '/app/analytics']) {
      const html = await page(path)
      assert.equal(total(html, 'calls'), '1', path)
      assert.equal(total(html, 'tests'), '2', path)
    }
    await t.db.query(
      `update calls set intent = case when is_test then 'Complaint' else 'Booking' end, quality_score = case when is_test then 10 else 80 end
       where workspace_id = $1`,
      [a.id],
    )
    const analytics = await page('/app/analytics')
    assert.match(analytics, />Booking</)
    assert.doesNotMatch(analytics, />Complaint</)
    assert.match(analytics.replaceAll('<!-- -->', ''), /AI handling: 80 out of 100 on average, over 1 scored calls/)
    assert.equal(total(analytics, 'qualified'), '1')
    assert.equal(total(analytics, 'handoffs'), '1')
    assert.equal(total(await page('/app'), 'minutes'), '1')
  })
})
