import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decide, limitsFrom } from '../../lib/limits.ts'

const limits = limitsFrom({})
const idle = { orgActive: 0, totalActive: 0, orgSeconds: 0, totalSeconds: 0, orgCalls: 0 }

test('defaults', () => {
  assert.deepEqual(limits, { maxCallSeconds: 600, orgConcurrent: 6, totalConcurrent: 8, orgDailySeconds: 3600, totalDailySeconds: 18000, orgDailyCalls: 100, orgConnecting: 2 })
})

test('a quiet business gets the full call length', () => {
  assert.deepEqual(decide(limits, idle), { ok: true, maxSeconds: 600 })
})

test('one business cannot take every line', () => {
  assert.equal(decide(limits, { ...idle, orgActive: 6, totalActive: 6 }).ok, false)
  assert.equal(decide(limits, { ...idle, orgActive: 0, totalActive: 6 }).ok, true)
  assert.equal(decide(limits, { ...idle, totalActive: 8 }).ok, false)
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

const plan = (name, env = {}, own = {}) => limitsFrom(env, { plan: name, maxConcurrent: null, dailyMinutes: null, ...own })

test('each plan has its own number of calls at once and its own daily minutes', () => {
  assert.deepEqual(['free', 'growth', 'professional'].map((p) => plan(p).orgConcurrent), [6, 10, 25])
  assert.deepEqual(['free', 'growth', 'professional'].map((p) => plan(p).orgDailySeconds / 60), [60, 100, 250])
  assert.equal(plan('something else').orgConcurrent, 6)
})

test('calls at once are set on their own, not worked out from the minutes', () => {
  assert.equal(plan('growth', { PLAN_GROWTH_DAILY_MINUTES: '5000' }).orgConcurrent, 10)
  assert.equal(plan('growth', { PLAN_GROWTH_CONCURRENCY: '4' }).orgDailySeconds, 6000)
  assert.equal(plan('free', { PLAN_FREE_CONCURRENCY: '3' }).orgConcurrent, 3)
})

test('an enterprise business can be given any limits', () => {
  assert.equal(plan('enterprise', { PLAN_ENTERPRISE_CONCURRENCY: '40' }).orgConcurrent, 40)
  const own = plan('enterprise', {}, { maxConcurrent: 80, dailyMinutes: 5000 })
  assert.deepEqual([own.orgConcurrent, own.orgDailySeconds], [80, 300_000])
})

test('no plan can have more calls than the servers can carry', () => {
  const answer = decide(plan('professional'), { ...idle, orgActive: 8, totalActive: 8 })
  assert.deepEqual(answer, { ok: false, error: 'All lines are busy. Try again in a few minutes.', limit: 'server_lines' })
  assert.equal(decide(plan('professional', { TOTAL_MAX_CONCURRENT: '40' }), { ...idle, orgActive: 8, totalActive: 8 }).ok, true)
})

test('the server-wide limits say they are ours, not the business’s, and can stop all new calls', () => {
  const mine = decide(limits, { ...idle, orgSeconds: 3600, totalSeconds: 18000 })
  assert.equal(mine.limit, 'business_minutes')
  const ours = decide(limits, { ...idle, totalSeconds: 18000 })
  assert.equal(ours.limit, 'server_minutes')
  assert.doesNotMatch(ours.error, /your|free/i)
  assert.equal(decide(limitsFrom({ TOTAL_DAILY_MINUTES: '0' }), idle).limit, 'server_minutes')
  assert.equal(decide(limitsFrom({ TOTAL_MAX_CONCURRENT: '0' }), idle).limit, 'server_lines')
})

test('calls that have not connected cannot be piled up to hold every line', () => {
  assert.equal(decide(limits, { ...idle, orgActive: 2, orgConnecting: 2, totalActive: 2 }).limit, 'business_connecting')
  assert.equal(decide(limits, { ...idle, orgActive: 5, orgConnecting: 1, totalActive: 5 }).ok, true)
  assert.equal(decide(limitsFrom({ ORG_MAX_CONNECTING: '10' }), { ...idle, orgActive: 3, orgConnecting: 3, totalActive: 3 }).ok, true)
})

test('the wallet limits a call to what it can pay for, and refuses when it cannot pay for the shortest call', () => {
  const limits = limitsFrom({}, undefined)
  assert.deepEqual(decide(limits, { ...idle, walletSeconds: 200 }), { ok: true, maxSeconds: 200 })
  const refused = decide(limits, { ...idle, walletSeconds: 29 })
  assert.equal(refused.ok, false)
  assert.equal(refused.limit, 'business_wallet')
  assert.match(refused.error, /wallet/i)
  assert.deepEqual(decide(limits, { ...idle, walletSeconds: null }), { ok: true, maxSeconds: 600 })
})

// A free trial is a free-plan business that has never paid and has no numbers of its own.
const trial = (env = {}) => limitsFrom(env, { plan: 'free', maxConcurrent: null, dailyMinutes: null, trial: true })
const nobody = { ...idle, trialActive: 0, trialSeconds: 0 }

test('a free trial business has one call at a time', () => {
  assert.equal(trial().orgConcurrent, 1)
  assert.deepEqual(decide(trial(), { ...nobody, orgActive: 1, totalActive: 1, trialActive: 1 }), {
    ok: false, error: 'Your business already has 1 call running. End it and try again.', limit: 'business_lines',
  })
  assert.equal(trial({ TRIAL_MAX_CONCURRENT: '2' }).orgConcurrent, 2)
})

test('free trials together cannot take every line, so paying businesses keep the rest', () => {
  const full = { ...nobody, totalActive: 3, trialActive: 3 }
  assert.equal(decide(trial(), full).limit, 'trial_lines')
  assert.equal(decide(limits, full).ok, true)
  assert.equal(decide(trial({ TRIAL_TOTAL_MAX_CONCURRENT: '4' }), full).ok, true)
})

test('free trials together cannot use all the minutes of the day', () => {
  assert.equal(decide(trial(), { ...nobody, totalSeconds: 6000, trialSeconds: 6000 }).limit, 'trial_minutes')
  assert.deepEqual(decide(trial(), { ...nobody, totalSeconds: 5900, trialSeconds: 5900 }), { ok: true, maxSeconds: 100 })
  assert.equal(decide(limits, { ...nobody, totalSeconds: 6000, trialSeconds: 6000 }).ok, true)
  assert.equal(decide(trial({ TRIAL_TOTAL_DAILY_MINUTES: '200' }), { ...nobody, totalSeconds: 6000, trialSeconds: 6000 }).ok, true)
})

test('a business with its own numbers or a paid plan is not held to the trial limits', () => {
  const own = limitsFrom({}, { plan: 'free', maxConcurrent: 4, dailyMinutes: null, trial: false })
  assert.equal(own.orgConcurrent, 4)
  assert.equal(decide(own, { ...nobody, trialActive: 3, totalActive: 3 }).ok, true)
})
