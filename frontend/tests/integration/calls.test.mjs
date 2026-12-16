import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b
before(
  async () => {
    t = await start()
    a = await t.business('alpha')
    b = await t.business('beta')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const usage = (who) => t.rows('select * from usage_events where workspace_id = $1 order by id', [who.id])
const post = (who, body) => t.request('/api/live-call', { method: 'POST', cookie: who.cookie, body })

/** Makes one real call and returns the saved row. */
async function talk(who, options) {
  const browser = t.call(who, options)
  const { status, callId } = await browser.started
  assert.equal(status, 200)
  await browser.left
  return t.finished(callId)
}

describe('call lifecycle', { timeout: 300_000 }, () => {
  test('closing the browser still saves duration, transcript, summary, appointment and recording', async () => {
    const summaries = t.summaries()
    const call = await talk(a, { mode: 'close', hold: 6 })
    assert.equal(call.state, 'COMPLETED')
    assert.equal(call.status, 'Completed')
    assert.ok(call.duration_sec >= 5 && call.duration_sec <= 15, `duration ${call.duration_sec}`)
    assert.ok(call.transcript.some((l) => l.text.includes('tomorrow at 5 pm')), JSON.stringify(call.transcript))
    assert.match(call.summary, /^Added to Appointments\. The caller asked for a visit\./)
    assert.deepEqual([call.intent, call.sentiment, call.quality_score], ['Booking', 'Positive', 80])
    assert.equal(call.outcome, 'Asked for a visit')
    assert.equal(t.summaries(), summaries + 1)
    assert.equal((await t.rows('select * from appointments where session_id = $1', [call.session_id])).length, 1)
    assert.deepEqual((await usage(a)).map((u) => [u.session_id, u.seconds]), [[call.session_id, call.duration_sec]])
    await t.waitFor(async () => existsSync(t.recording(call.session_id)), 'the recording')
  })

  test('words spoken over the opening do not cut it off or enter the call', async () => {
    const call = await t.one('select transcript from calls where workspace_id = $1 order by id limit 1', [a.id])
    assert.equal(call.transcript.some((l) => l.text.includes('over the opening')), false, JSON.stringify(call.transcript))
  })

  test('the opening says AI and recorded even when the greeting mentions records', () => {
    assert.equal(t.spoken()[0], 'You are speaking with an AI assistant. This call is being recorded. We keep your medical records safe.')
  })

  test('Telugu and Hindi openings carry both notices', async () => {
    for (const [language, ai, recorded] of [
      ['Telugu', 'AI అసిస్టెంట్', 'ఈ కాల్ రికార్డ్ అవుతుంది.'],
      ['Hindi', 'AI असिस्टेंट', 'यह कॉल रिकॉर्ड की जा रही है।'],
    ]) {
      await t.publish(b, { language, greeting: 'x' })
      await talk(b, { mode: 'close', hold: 2 })
      const opening = t.spoken().findLast((line) => line.includes(ai))
      assert.ok(opening?.includes(recorded) && opening.endsWith(' x'), t.spoken().join(' | '))
    }
  })

  test('a killed browser is noticed and the call is still saved', async () => {
    const call = await talk(a, { mode: 'vanish', hold: 4 })
    assert.equal(call.state, 'COMPLETED')
    assert.ok(call.duration_sec >= 3 && call.duration_sec <= 60, `duration ${call.duration_sec}`)
  })

  test('the End call button ends it once', async () => {
    const before = (await usage(a)).length
    const call = await talk(a, { mode: 'end', hold: 3 })
    assert.equal(call.state, 'COMPLETED')
    assert.equal((await usage(a)).length, before + 1)
    const again = await post(a, { action: 'end', callId: call.id })
    assert.equal(again.status, 200)
    assert.equal((await usage(a)).length, before + 1)
  })

  test('a browser that never connects audio is not charged and frees its line', async () => {
    const before = (await usage(a)).length
    const browser = t.call(a, { mode: 'silent' })
    const { callId } = await browser.started
    const call = await t.finished(callId, 30_000)
    assert.equal(call.state, 'FAILED')
    assert.equal(call.state_reason, 'never connected')
    assert.equal(call.duration_sec, 0)
    assert.equal((await usage(a)).length, before)
  })

  test('the server, not the browser, chooses the session id', async () => {
    const chosen = randomUUID()
    const answer = await post(a, { action: 'offer', callerId: a.callerId, sessionId: chosen, sdp: 'v=0' })
    assert.equal((await t.rows('select 1 from calls where session_id = $1', [chosen])).length, 0)
    if (answer.status === 200) await t.finished(answer.json.callId, 30_000) // frees the line
  })

  test('a service restart during a call saves it as failed with the time used', async () => {
    const browser = t.call(a, { mode: 'close', hold: 14 })
    const { callId } = await browser.started
    await browser.audio
    await new Promise((resolve) => setTimeout(resolve, 7000))
    await t.stopVoice('SIGKILL')
    await t.startVoice()
    const call = await t.finished(callId)
    assert.equal(call.state, 'FAILED')
    assert.equal(call.state_reason, 'voice service restarted')
    assert.ok(call.duration_sec >= 4, `duration ${call.duration_sec}`)
    await browser.left
  })

  test('a call that ends while the website is down is delivered when it is back', async () => {
    const browser = t.call(a, { mode: 'close', hold: 5 })
    const { callId } = await browser.started
    await browser.audio
    await t.stopApp()
    await browser.left
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await t.startApp()
    const call = await t.finished(callId)
    assert.equal(call.state, 'COMPLETED')
    assert.ok(call.duration_sec >= 4)
  })
})

describe('duplicate and forged reports', { timeout: 120_000 }, () => {
  test('the same report many times has one effect', async () => {
    const row = await t.savedCall(a)
    const slot = '2027-03-02T11:30:00.000Z'
    const event = t.endedEvent(a, row, { slot })
    const summaries = t.summaries()
    const usageBefore = (await usage(a)).length
    const answers = await Promise.all([t.report(event), t.report(event), t.report(event)])
    assert.deepEqual(answers.map((r) => r.status), [200, 200, 200])
    await t.finished(row.id)
    assert.equal((await t.report(event)).status, 200)
    assert.equal(t.summaries(), summaries + 1)
    assert.equal((await usage(a)).length, usageBefore + 1)
    assert.equal((await t.rows('select 1 from appointments where session_id = $1', [row.session_id])).length, 1)
  })

  test('a later "started" or a different result cannot reopen a finished call', async () => {
    const row = await t.savedCall(a)
    await t.report(t.endedEvent(a, row, { seconds: 20 }))
    await t.report({ ...t.endedEvent(a, row), type: 'started', state: 'ACTIVE' })
    await t.report(t.endedEvent(a, row, { state: 'FAILED', seconds: 500 }))
    const call = await t.one('select state, duration_sec from calls where id = $1', [row.id])
    assert.deepEqual(call, { state: 'COMPLETED', duration_sec: 20 })
  })

  test('a failed summary does not hold up the report, and is made later', async () => {
    const row = await t.savedCall(a)
    t.failSummaries(true)
    assert.equal((await t.report(t.endedEvent(a, row))).status, 200)
    let call = await t.one('select processing, duration_sec, transcript from calls where id = $1', [row.id])
    assert.notEqual(call.processing, 'done')
    assert.equal(call.duration_sec, 30)
    assert.equal(call.transcript.length, 1)
    t.failSummaries(false)
    call = await t.finished(row.id)
    assert.equal(call.outcome, 'Asked for a visit')
  })

  test('reports without the secret, or for another business, change nothing', async () => {
    const row = await t.savedCall(a)
    assert.equal((await t.report(t.endedEvent(a, row), 'wrong')).status, 403)
    assert.equal((await t.report(t.endedEvent(b, row))).status, 404)
    assert.equal((await t.one('select state from calls where id = $1', [row.id])).state, 'ACTIVE')
    await t.db.query(`delete from calls where id = $1`, [row.id])
  })

  test('a call nobody reports is closed, and a late report still corrects it', async () => {
    const row = await t.savedCall(a, { started: new Date(Date.now() - 3600_000) })
    await t.report({ type: 'maintenance' })
    assert.deepEqual(await t.one('select state, processing from calls where id = $1', [row.id]), { state: 'FAILED', processing: 'done' })
    await t.report(t.endedEvent(a, row, { seconds: 90 }))
    await t.finished(row.id)
    assert.deepEqual(await t.one('select state, duration_sec from calls where id = $1', [row.id]), { state: 'COMPLETED', duration_sec: 90 })
  })
})

describe('limits', { timeout: 120_000 }, () => {
  let c, d

  before(async () => {
    c = await t.business('gamma')
    d = await t.business('delta')
    // Two calls at once each, to reach the limit with few calls.
    await t.rows('update workspaces set max_concurrent = 2 where id = any($1)', [[c.id, d.id]])
  })

  test('one business gets two lines and cannot block another', async () => {
    const one = t.call(c, { hold: 8 })
    const two = t.call(c, { hold: 8 })
    assert.equal((await one.started).status, 200)
    assert.equal((await two.started).status, 200)
    const three = t.call(c, { hold: 1 })
    const refused = await three.started
    assert.equal(refused.status, 429)
    assert.match(refused.error, /already has 2 calls/)
    const other = t.call(d, { hold: 1 })
    assert.equal((await other.started).status, 200)
    await Promise.all([one.left, two.left, three.left, other.left])
    for (const browser of [one, two, other]) await t.finished(browser.output[0].callId)
  })

  test('used-up minutes stop new calls, and deleting calls does not give them back', async () => {
    await t.db.query('update workspaces set daily_minutes = 1 where id = $1', [d.id])
    const row = await t.savedCall(d)
    await t.report(t.endedEvent(d, row, { seconds: 60 }))
    await t.finished(row.id)
    assert.equal((await t.request(`/api/calls/${row.id}`, { method: 'DELETE', cookie: d.cookie })).status, 200)
    const refused = await post(d, { action: 'offer', callerId: d.callerId, sdp: 'v=0' })
    assert.equal(refused.status, 429)
    assert.match(refused.json.error, /minutes are used up/)
  })

  test('the call length is cut to what is left of the day', async () => {
    await t.db.query('update workspaces set daily_minutes = 2 where id = $1', [d.id])
    const browser = t.call(d, { hold: 1 })
    const { status, callId } = await browser.started
    assert.equal(status, 200)
    await browser.left
    const call = await t.finished(callId)
    assert.ok(call.max_seconds <= 60, `max ${call.max_seconds}`)
  })

  test('a lead without consent or marked do-not-contact cannot be called', async () => {
    for (const [stage, consent] of [['New', 'Missing'], ['Do Not Contact', 'Verified']]) {
      const lead = await t.one(
        `insert into leads (workspace_id, name, phone, stage, consent) values ($1, 'L', $2, $3, $4) returning id`,
        [c.id, `+91${stage}`, stage, consent],
      )
      assert.equal((await post(c, { action: 'offer', callerId: c.callerId, leadId: lead.id, sdp: 'v=0' })).status, 403)
    }
  })
})
