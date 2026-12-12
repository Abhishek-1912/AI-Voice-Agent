// The speech provider refusing (no credit, outage): the caller hears nothing, so the call must not count as fine.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { start } from './harness.mjs'

let t, a
before(
  async () => {
    t = await start()
    a = await t.business('alpha')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

test('a call in which the AI never managed to speak is saved as failed, and counted as a failure', { timeout: 100_000 }, async () => {
  writeFileSync(path.join(t.data, 'voice-down'), '')
  const browser = t.call(a, { hold: 4 })
  const { callId } = await browser.started
  await browser.left
  const call = await t.finished(callId)
  assert.equal(call.state, 'FAILED')
  assert.equal(call.state_reason, 'speech provider error')
  assert.match((await t.voice('/live/metrics')).text, /^vaani_call_failures_total\{reason="speech provider error"\} 1$/m)
  assert.match(readFileSync(path.join(t.data, 'servers.log'), 'utf8'), /"event": "provider\.error"/)
})
