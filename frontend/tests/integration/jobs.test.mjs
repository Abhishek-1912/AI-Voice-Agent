// What happens after a call: the job queue, its retries and recovery, and the record of what happened to each call.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { after, before, describe, test } from 'node:test'
import { FRONTEND, start } from './harness.mjs'

let t, a
before(
  async () => {
    t = await start()
    a = await t.business('alpha')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const job = (callId) => t.one('select * from jobs where call_id = $1', [callId])
const call = (id) => t.one('select * from calls where id = $1', [id])
const events = async (id) => (await t.rows('select state from call_events where call_id = $1 order by id', [id])).map((e) => e.state)
const jobIs = (callId, status) => t.waitFor(async () => (await job(callId))?.status === status && (await job(callId)), `job ${status}`, 30_000)
const report = async (changes) => {
  const row = await t.savedCall(a)
  assert.equal((await t.report(t.endedEvent(a, row, changes))).status, 200)
  return row
}

describe('post-call jobs', { timeout: 200_000 }, () => {
  test('one job per call, however many times it is reported', async () => {
    const row = await t.savedCall(a)
    const event = t.endedEvent(a, row)
    await Promise.all([t.report(event), t.report(event), t.report(event)])
    await t.finished(row.id)
    await t.report(event)
    assert.equal((await t.one('select count(*)::int as n from jobs where call_id = $1', [row.id])).n, 1)
    assert.equal((await job(row.id)).status, 'done')
  })

  test('the booking does not wait for the summary', async () => {
    t.failSummaries(true)
    const row = await report({ slot: '2027-04-02T11:30:00.000Z' })
    await t.waitFor(async () => (await t.rows('select 1 from appointments where session_id = $1', [row.session_id])).length, 'the booking')
    assert.notEqual((await call(row.id)).processing, 'done')
    t.failSummaries(false)
    const saved = await t.finished(row.id)
    assert.match(saved.summary, /^Added to Appointments\./)
    assert.equal((await t.one('select name from appointments where session_id = $1', [row.session_id])).name, 'Ravi')
  })

  test('it gives up after three tries, says so, and can be run again', async () => {
    t.failSummaries(true)
    const row = await report()
    const failed = await jobIs(row.id, 'failed')
    assert.equal(failed.attempts, 3)
    assert.ok(failed.last_error)
    assert.doesNotMatch(failed.last_error, /Ravi|five pm/)
    const shown = await call(row.id)
    assert.equal(shown.processing, 'done')
    assert.equal(shown.outcome, 'No summary')

    t.failSummaries(false)
    execFileSync('node', ['scripts/retry-failed-jobs.mjs'], { cwd: FRONTEND, env: { ...process.env, DATABASE_URL: t.databaseUrl }, stdio: 'pipe' })
    await jobIs(row.id, 'done')
    assert.equal((await call(row.id)).outcome, 'Asked for a visit')
  })

  test('a job waits while the website is stopped, and one left half done is picked up again', async () => {
    t.failSummaries(true)
    const row = await report()
    await t.stopApp()
    // As if the process died while running it.
    await t.db.query(`update jobs set status = 'running', locked_at = now() - interval '10 minutes' where call_id = $1`, [row.id])
    t.failSummaries(false)
    await t.startApp()
    await jobIs(row.id, 'done')
    assert.equal((await call(row.id)).outcome, 'Asked for a visit')
  })

  test('deleting the call takes its job with it', async () => {
    const row = await report()
    await t.finished(row.id)
    assert.equal((await t.request(`/api/calls/${row.id}`, { method: 'DELETE', cookie: a.cookie })).status, 200)
    assert.equal(await job(row.id), undefined)
  })
})

describe('the record of a call', { timeout: 120_000 }, () => {
  test('a real call records each step once, with its length', async () => {
    const browser = t.call(a, { hold: 3 })
    const { callId } = await browser.started
    await browser.left
    await t.finished(callId)
    assert.deepEqual(await events(callId), ['CREATED', 'RINGING', 'ACTIVE', 'COMPLETED'])
    assert.ok((await call(callId)).duration_sec >= 3)
  })

  test('repeated, late and conflicting reports add nothing', async () => {
    const row = await t.savedCall(a)
    const ended = t.endedEvent(a, row)
    for (const event of [{ ...ended, type: 'started', state: 'ACTIVE' }, ended, ended, { ...ended, type: 'started', state: 'ACTIVE' }, { ...ended, state: 'FAILED' }])
      await t.report(event)
    assert.deepEqual(await events(row.id), ['ACTIVE', 'COMPLETED'])
  })

  test('a service that was only cut off corrects the call that was closed for it', async () => {
    const row = await t.savedCall(a)
    const guess = t.endedEvent(a, row, { state: 'FAILED', reason: 'voice worker lost', seconds: 20 })
    await t.report(guess)
    await t.finished(row.id)
    const tried = () => t.one('select attempts from jobs where call_id = $1', [row.id])
    const once = await tried()
    await t.report(guess) // the same guess again changes nothing
    assert.deepEqual(await tried(), once)
    const lines = [...guess.lines, { speaker: 'Caller', text: 'and please call my brother too', t: '4:50' }]
    await t.report(t.endedEvent(a, row, { seconds: 300, lines }))
    const saved = await t.finished(row.id)
    assert.deepEqual([saved.state, saved.duration_sec, saved.transcript.length], ['COMPLETED', 300, 2])
    assert.equal((await t.one('select seconds from usage_events where session_id = $1', [row.session_id])).seconds, 300)
    assert.ok((await tried()).attempts > once.attempts, 'the summary was made again')
    await t.report(guess) // arriving late, the guess does not undo the real report
    assert.equal((await t.one('select state from calls where id = $1', [row.id])).state, 'COMPLETED')
  })

  test('a call nobody reports is recorded as failed', async () => {
    const row = await t.savedCall(a, { started: new Date(Date.now() - 3600_000) })
    await t.report({ type: 'maintenance' })
    assert.deepEqual(await events(row.id), ['FAILED'])
  })
})
