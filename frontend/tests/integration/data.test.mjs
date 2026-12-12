// Access to other businesses' data, deletion and retention.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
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

const remove = (who, path) => t.request(path, { method: 'DELETE', cookie: who.cookie })
const get = (who, path) => t.request(path, { cookie: who?.cookie })
const count = async (query, values) => (await t.one(query, values)).count

/** A real, finished call with a recording. */
async function recorded(who, leadId) {
  const browser = t.call(who, { hold: 4, leadId })
  const { callId } = await browser.started
  await browser.left
  const call = await t.finished(callId)
  await t.waitFor(async () => existsSync(t.recording(call.session_id)), 'the recording')
  return call
}

const newLead = (who, phone) =>
  t.one(`insert into leads (workspace_id, name, phone, consent) values ($1, 'Secret Person', $2, 'Verified') returning id`, [who.id, phone])

describe('one business cannot reach another', { timeout: 120_000 }, () => {
  let call, lead

  before(async () => {
    lead = await newLead(a, '+919876543210')
    call = await recorded(a, lead.id)
  })

  test('its own recording plays', async () => {
    assert.equal((await get(a, `/api/recording/${call.id}`)).status, 200)
  })

  test('every call, recording and deletion request is refused to the other business', async () => {
    assert.equal((await get(b, `/api/recording/${call.id}`)).status, 404)
    for (const action of ['sync', 'end']) {
      const answer = await t.request('/api/live-call', { method: 'POST', cookie: b.cookie, body: { action, callId: call.id } })
      assert.equal(answer.status, 404, action)
    }
    for (const path of [`/api/calls/${call.id}`, `/api/calls/${call.id}/recording`, `/api/leads/${lead.id}`, `/api/ai-callers/${a.callerId}`, '/api/demo-requests/1']) {
      assert.equal((await remove(b, path)).status, 404, path)
    }
    const offer = (body) => t.request('/api/live-call', { method: 'POST', cookie: b.cookie, body: { action: 'offer', sdp: 'v=0', ...body } })
    assert.equal((await offer({ callerId: a.callerId })).status, 404)
    assert.equal((await offer({ callerId: b.callerId, leadId: lead.id })).status, 404)
    for (const page of ['/app', '/app/calls', '/app/leads', '/app/appointments']) {
      assert.equal((await get(b, page)).text.includes('Secret Person'), false, page)
    }
    assert.ok(existsSync(t.recording(call.session_id)))
    assert.equal(await count('select count(*)::int from calls where id = $1', [call.id]), 1)
  })

  test('signed out means no access and no deletion', async () => {
    assert.equal((await get(null, `/api/recording/${call.id}`)).location, '/login')
    assert.equal((await t.request(`/api/calls/${call.id}`, { method: 'DELETE' })).location, '/login')
    assert.equal(await count('select count(*)::int from calls where id = $1', [call.id]), 1)
  })
})

describe('deletion and retention', { timeout: 200_000 }, () => {
  test('deleting a recording removes the file and keeps the call', async () => {
    const call = await recorded(a)
    assert.equal((await remove(a, `/api/calls/${call.id}/recording`)).status, 200)
    assert.equal(existsSync(t.recording(call.session_id)), false)
    assert.equal((await get(a, `/api/recording/${call.id}`)).status, 404)
    assert.equal(await count('select count(*)::int from calls where id = $1', [call.id]), 1)
    assert.equal(await count('select count(*)::int from pending_deletions'), 0)
  })

  test('deleting a call removes it and its audio but keeps the minutes', async () => {
    const call = await recorded(a)
    assert.equal((await remove(a, `/api/calls/${call.id}`)).status, 200)
    assert.equal(existsSync(t.recording(call.session_id)), false)
    assert.equal(await count('select count(*)::int from calls where id = $1', [call.id]), 0)
    assert.equal(await count('select count(*)::int from usage_events where session_id = $1', [call.session_id]), 1)
  })

  test('deleting a lead removes their calls, audio and appointments', async () => {
    await t.db.query('delete from appointments') // the scripted caller always asks for the same time
    const lead = await newLead(a, '+919000000001')
    const call = await recorded(a, lead.id)
    assert.equal(await count('select count(*)::int from appointments where session_id = $1', [call.session_id]), 1)
    assert.equal((await remove(a, `/api/leads/${lead.id}`)).status, 200)
    assert.equal(existsSync(t.recording(call.session_id)), false)
    for (const [table, where, value] of [['leads', 'id', lead.id], ['calls', 'id', call.id], ['appointments', 'phone', '+919000000001']]) {
      assert.equal(await count(`select count(*)::int from ${table} where ${where} = $1`, [value]), 0, table)
    }
  })

  test('a running call cannot be deleted', async () => {
    const lead = await newLead(a, '+919000000002')
    const row = await t.savedCall(a, { phone: '+919000000002' })
    for (const path of [`/api/calls/${row.id}`, `/api/leads/${lead.id}`, `/api/ai-callers/${a.callerId}`]) {
      assert.equal((await remove(a, path)).status, 409, path)
    }
    await t.db.query('delete from calls where id = $1', [row.id])
  })

  test('with the voice service off, audio is queued and removed later', async () => {
    const call = await recorded(a)
    await t.stopVoice()
    assert.equal((await remove(a, `/api/calls/${call.id}`)).status, 200)
    assert.equal(await count('select count(*)::int from pending_deletions'), 1)
    await t.startVoice() // the service asks the app to clean up when it starts
    await t.waitFor(async () => !existsSync(t.recording(call.session_id)), 'the queued deletion')
  })

  test('after 90 days what was said and the audio are removed; newer calls stay', async () => {
    const old = await recorded(a)
    const recent = await recorded(a)
    await t.db.query(`update calls set started_at = now() - interval '91 days' where id = $1`, [old.id])
    await t.db.query(`update calls set started_at = now() - interval '89 days' where id = $1`, [recent.id])
    assert.equal((await t.report({ type: 'maintenance' })).status, 200)
    const gone = await t.one('select transcript, summary, fields, contact from calls where id = $1', [old.id])
    assert.deepEqual([gone.transcript, gone.summary, gone.fields], [[], 'Removed after 90 days.', []])
    assert.equal(existsSync(t.recording(old.session_id)), false)
    assert.ok((await t.one('select transcript from calls where id = $1', [recent.id])).transcript.length > 0)
    assert.ok(existsSync(t.recording(recent.session_id)))
  })

  test('deleting an AI caller keeps its past calls', async () => {
    const before = await count('select count(*)::int from calls where workspace_id = $1', [b.id])
    const call = await recorded(b)
    assert.equal((await remove(b, `/api/ai-callers/${b.callerId}`)).status, 200)
    assert.equal(await count('select count(*)::int from calls where workspace_id = $1', [b.id]), before + 1)
    assert.equal((await t.one('select ai_caller_id, agent from calls where id = $1', [call.id])).agent, 'beta caller')
  })
})

test('public pages make no claim the product cannot meet', async () => {
  for (const page of ['/', '/terms', '/privacy', '/refund', '/signup', '/login', '/forgot-password']) {
    const answer = await t.request(page)
    assert.equal(answer.status, 200, page)
    assert.doesNotMatch(answer.text, /answers and makes|balance is zero|is not called again|Every enquiry called quickly/i, page)
  }
})
