// Two real voice services sharing a real Redis: where calls run, the shared limits, and what survives a failure.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b, c
before(
  async () => {
    t = await start({ ORG_MAX_CONCURRENT: '2', TOTAL_MAX_CONCURRENT: '3', voiceEnv: { WORKER_MAX_CALLS: '2', TOTAL_MAX_CONCURRENT: '3' } })
    await t.startVoice('b')
    a = await t.business('alpha')
    b = await t.business('beta')
    c = await t.business('gamma')
  },
  { timeout: 180_000 },
)
after(() => t.stop())

const row = (id) => t.one('select * from calls where id = $1', [id])
const begin = async (who, options) => {
  const call = t.call(who, options)
  const answer = await call.started
  return { ...call, ...answer }
}
const where = async (callId) => {
  const { session_id } = await row(callId)
  for (const name of ['a', 'b']) if (existsSync(path.join(t.folder(name), 'recordings', `${session_id}.wav`))) return name
}
const ready = (name) => t.voice('/health/ready', name)

describe('several voice services', { timeout: 300_000 }, () => {
  test('calls are spread over them, and the business and total limits hold across them', async () => {
    const running = [await begin(a, { hold: 8 }), await begin(a, { hold: 8 }), await begin(b, { hold: 8 })]
    assert.deepEqual(running.map((r) => r.status), [200, 200, 200])
    const busy = await Promise.all(['a', 'b'].map(async (name) => (await ready(name)).json.activeCalls))
    assert.ok(busy[0] >= 1 && busy[1] >= 1, `calls per service: ${busy}`)
    assert.equal(busy[0] + busy[1], 3)
    assert.equal((await begin(a, { hold: 1 })).status, 429) // the business has its two
    assert.equal((await begin(c, { hold: 1 })).status, 429) // all three lines are in use
    await Promise.all(running.map((r) => r.left))
    for (const r of running) await t.finished(r.callId)
    const after = await begin(c, { hold: 1 })
    assert.equal(after.status, 200)
    await after.left
    await t.finished(after.callId)
  })

  test('a call on the other service can be followed, ended, heard and deleted', async () => {
    // Keep the first service busy, so the next call runs on the second.
    const fill = await begin(a, { hold: 14 })
    assert.equal(await fill.audio, true)
    let other = await begin(c, { mode: 'end', hold: 5 })
    assert.equal(other.status, 200)
    await other.audio
    const synced = await t.waitFor(async () => {
      const answer = await t.request('/api/live-call', { method: 'POST', cookie: c.cookie, body: { action: 'sync', callId: other.callId } })
      return answer.json?.transcript?.length ? answer.json : null
    }, 'the live transcript', 15_000)
    assert.ok(synced.transcript.length)
    await other.left
    const call = await t.finished(other.callId)
    assert.equal(call.state, 'COMPLETED')
    const heard = await t.request(`/api/recording/${call.id}`, { cookie: c.cookie })
    assert.equal(heard.status, 200)
    assert.equal((await t.request(`/api/recording/${call.id}`, { cookie: a.cookie })).status, 404)
    const name = await where(call.id)
    assert.equal(name, 'b', 'the call should have run on the second service')
    assert.equal((await t.request(`/api/calls/${call.id}`, { method: 'DELETE', cookie: c.cookie })).status, 200)
    await t.waitFor(async () => !existsSync(path.join(t.folder(name), 'recordings', `${call.session_id}.wav`)), 'the recording to go', 10_000)
    await fill.left
    await t.finished(fill.callId)
  })

  test('when a voice service dies, the other one closes its calls and keeps the minutes', async () => {
    const calls = [await begin(a, { hold: 12, mode: 'vanish' }), await begin(b, { hold: 12, mode: 'vanish' })]
    for (const call of calls) assert.equal(await call.audio, true)
    await new Promise((resolve) => setTimeout(resolve, 6500)) // long enough for one checkpoint of the time used
    const onB = (await ready('b')).json.activeCalls
    assert.ok(onB >= 1)
    await t.stopVoice('SIGKILL', 'b')
    const lost = await t.waitFor(
      async () => (await t.rows(`select * from calls where id = any($1) and state_reason = 'voice worker lost'`, [calls.map((x) => x.callId)])).at(0),
      'the lost call to be closed',
      30_000,
    )
    assert.equal(lost.state, 'FAILED')
    assert.ok(lost.duration_sec >= 4, `seconds kept: ${lost.duration_sec}`)
    assert.ok(await t.one('select 1 from usage_events where session_id = $1', [lost.session_id]))
    for (const call of calls) await t.finished(call.callId)
    await t.startVoice('b')
  })
})

describe('monitoring', { timeout: 100_000 }, () => {
  test('each call keeps how long the steps took, and the totals can be read with the secret only', async () => {
    const call = await begin(c, { hold: 3 })
    await call.left
    const saved = await t.finished(call.callId)
    assert.ok(saved.metrics.tts.count >= 1)
    assert.equal(saved.metrics.tts.average, 0.25)
    const totals = await t.voice('/live/metrics')
    assert.match(totals.text, /^vaani_calls_total\{state="COMPLETED"\} \d+$/m)
    assert.match(totals.text, /^vaani_latency_seconds_count\{step="tts"\} \d+$/m)
    assert.match(totals.text, /^vaani_workers 2$/m)
    assert.doesNotMatch(totals.text, /Ravi|five pm|Biz /)
    assert.equal((await t.request('http://127.0.0.1:8799/live/metrics')).status, 403)
    const app = await t.request('/api/internal/metrics', { headers: { 'X-Voice-Secret': t.secret } })
    assert.match(app.text, /^vaani_jobs\{status="done"\} \d+$/m)
    assert.match(app.text, /^vaani_jobs_oldest_waiting_seconds 0$/m)
    assert.equal((await t.request('/api/internal/metrics')).status, 403)
  })
})

describe('Redis', { timeout: 300_000 }, () => {
  test('a restart during a call loses neither the call nor the limits', async () => {
    const call = await begin(a, { hold: 9 })
    await call.audio
    await t.redis.stop()
    assert.equal((await ready('a')).status, 503)
    assert.equal((await begin(b, { hold: 1 })).status !== 200, true) // no new calls without shared limits
    await t.redis.start()
    await t.waitFor(async () => (await ready('a')).status === 200, 'the voice service to be ready again', 10_000)
    const second = await begin(a, { hold: 2 })
    assert.equal(second.status, 200)
    assert.equal((await begin(a, { hold: 1 })).status, 429) // the running call still counts
    await Promise.all([call.left, second.left])
    const saved = await t.finished(call.callId)
    assert.equal(saved.state, 'COMPLETED')
    assert.ok(saved.duration_sec >= 7)
    assert.ok(saved.transcript.length)
  })
})
