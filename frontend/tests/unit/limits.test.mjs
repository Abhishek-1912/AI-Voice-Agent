import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decide, limitsFrom } from '../../lib/limits.ts'

const limits = limitsFrom({})
const idle = { orgActive: 0, totalActive: 0, orgSeconds: 0, totalSeconds: 0, orgCalls: 0 }

test('defaults', () => {
  assert.deepEqual(limits, { maxCallSeconds: 600, orgConcurrent: 2, totalConcurrent: 5, orgDailySeconds: 3600, totalDailySeconds: 18000, orgDailyCalls: 100 })
})

test('a quiet business gets the full call length', () => {
  assert.deepEqual(decide(limits, idle), { ok: true, maxSeconds: 600 })
})

test('one business cannot take every line', () => {
  assert.equal(decide(limits, { ...idle, orgActive: 2, totalActive: 2 }).ok, false)
  assert.equal(decide(limits, { ...idle, orgActive: 0, totalActive: 2 }).ok, true)
  assert.equal(decide(limits, { ...idle, totalActive: 5 }).ok, false)
})

test('the last call of the day is shortened to the minutes left', () => {
  assert.deepEqual(decide(limits, { ...idle, orgSeconds: 3500 }), { ok: true, maxSeconds: 100 })
  assert.equal(decide(limits, { ...idle, orgSeconds: 3595 }).ok, false)
  assert.equal(decide(limits, { ...idle, totalSeconds: 18000 }).ok, false)
  assert.equal(decide(limits, { ...idle, orgCalls: 100 }).ok, false)
})

test('a business can be given its own limits; bad settings fall back to defaults', () => {
  assert.equal(decide(limitsFrom({}, { maxConcurrent: 4, dailyMinutes: null }), { ...idle, orgActive: 3 }).ok, true)
  assert.equal(limitsFrom({}, { maxConcurrent: null, dailyMinutes: 0 }).orgDailySeconds, 0)
  assert.equal(limitsFrom({ MAX_CALL_SECONDS: 'abc' }).maxCallSeconds, 600)
  assert.equal(limitsFrom({ ORG_DAILY_MINUTES: '5' }).orgDailySeconds, 300)
})
