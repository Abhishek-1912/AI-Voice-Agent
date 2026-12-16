// Card numbers, ID numbers and one-time codes are hidden before the words of a call are saved or shown.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { APP, start } from './harness.mjs'

let t, who
before(
  async () => {
    t = await start()
    who = await t.business('redact')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const SECRETS = /4111 1111|482913|2345 6789|ABCDE1234F/
const lines = [
  { speaker: 'Caller', text: 'my card is 4111 1111 1111 1111 and OTP 482913', t: '0:01' },
  { speaker: 'Caller', text: 'aadhaar 2345 6789 0123, PAN ABCDE1234F, call 9876543210', t: '0:05' },
]

test('a finished call is saved without them, and so is everything made from it', { timeout: 120_000 }, async () => {
  const row = await t.savedCall(who)
  assert.equal((await t.report(t.endedEvent(who, row, { lines, handoff: 'wants help with OTP 482913' }))).status, 200)
  const call = await t.finished(row.id)
  const everything = JSON.stringify([call.transcript, call.summary, call.outcome, call.fields, call.handoff_reason])
  assert.doesNotMatch(everything, SECRETS)
  assert.match(call.transcript[0].text, /\[hidden\]/)
  assert.match(call.transcript[1].text, /9876543210/)
})

test('words saved before this rule are hidden when shown or downloaded', { timeout: 120_000 }, async () => {
  const row = await t.savedCall(who)
  await t.one(`update calls set state = 'COMPLETED', processing = 'done', transcript = $2, summary = 'OTP 482913' where id = $1 returning id`, [row.id, JSON.stringify(lines)])
  const sync = await t.request('/api/live-call', { method: 'POST', cookie: who.cookie, body: { action: 'sync', callId: row.id } })
  assert.equal(sync.status, 200)
  assert.doesNotMatch(JSON.stringify(sync.json), SECRETS)
  const csv = await (await fetch(`${APP}/api/export/calls`, { headers: { cookie: who.cookie } })).text()
  assert.match(csv, /\[hidden\]/)
  assert.doesNotMatch(csv, SECRETS)
  const page = await (await fetch(`${APP}/app/calls`, { headers: { cookie: who.cookie } })).text()
  assert.doesNotMatch(page, SECRETS)
})
