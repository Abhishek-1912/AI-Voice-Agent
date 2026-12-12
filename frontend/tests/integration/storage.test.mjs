// Recordings in S3-compatible storage: upload, who may play them, failures, moving old ones, deletion and retention.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b
before(
  async () => {
    t = await start({ s3: true, RETENTION_DAYS: '30' })
    a = await t.business('alpha')
    b = await t.business('beta')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const key = (sessionId) => `recordings/${sessionId}.wav`
const stored = async (sessionId) => (await t.storage.keys()).includes(key(sessionId))
const uploaded = (sessionId) =>
  t.waitFor(async () => (await stored(sessionId)) && !existsSync(t.recording(sessionId)), 'the upload', 20_000)
const realCall = async (who) => {
  const browser = t.call(who, { hold: 3 })
  const { callId } = await browser.started
  await browser.left
  return t.finished(callId)
}
const oldRecording = () => {
  const sessionId = randomUUID()
  mkdirSync(path.dirname(t.recording(sessionId)), { recursive: true })
  writeFileSync(t.recording(sessionId), 'RIFF an earlier recording')
  return sessionId
}

describe('recordings in object storage', { timeout: 300_000 }, () => {
  let call

  test('a finished call is uploaded and no longer kept on the voice server', async () => {
    call = await realCall(a)
    await uploaded(call.session_id)
  })

  test('only its business can play it, through a link that expires', async () => {
    const mine = await t.request(`/api/recording/${call.id}`, { cookie: a.cookie })
    assert.equal(mine.status, 302)
    assert.ok(mine.location.startsWith(t.storage.url))
    assert.match(mine.location, /Signature=/)
    assert.match(mine.location, /Expires=/)
    assert.equal((await (await fetch(mine.location)).text()).slice(0, 4), 'RIFF')
    assert.equal((await t.request(`/api/recording/${call.id}`, { cookie: b.cookie })).status, 404)
    assert.equal((await t.request(`/api/recording/${call.id}`)).status, 307)
  })

  test('recordings made before storage was set up are moved to it', async () => {
    const sessionId = oldRecording()
    await uploaded(sessionId)
  })

  test('if storage refuses, the recording stays and is uploaded later', async () => {
    await t.storage.removeBucket()
    const sessionId = oldRecording()
    await new Promise((resolve) => setTimeout(resolve, 3000))
    assert.ok(existsSync(t.recording(sessionId)))
    await t.storage.createBucket()
    await uploaded(sessionId)
  })

  test('deleting a call deletes it from storage', async () => {
    const gone = await realCall(a)
    await uploaded(gone.session_id)
    assert.equal((await t.request(`/api/calls/${gone.id}`, { method: 'DELETE', cookie: a.cookie })).status, 200)
    await t.waitFor(async () => !(await stored(gone.session_id)), 'the recording to go', 10_000)
  })

  test('recordings older than the set number of days are removed', async () => {
    const old = await realCall(a)
    await uploaded(old.session_id)
    await t.db.query(`update calls set started_at = now() - interval '40 days' where id = $1`, [old.id])
    await t.report({ type: 'maintenance' })
    await t.waitFor(async () => !(await stored(old.session_id)), 'the old recording to go', 10_000)
    assert.equal((await t.request(`/api/recording/${old.id}`, { cookie: a.cookie })).status, 404)
    assert.match((await t.request('/privacy')).text, /30 days/)
  })
})
