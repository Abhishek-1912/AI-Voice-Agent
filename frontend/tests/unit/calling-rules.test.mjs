import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULTS, minuteInIndia, problemWith, settingsProblem } from '../../lib/calling-rules.ts'

// 16 December 2026 is a Wednesday. India is UTC+05:30.
const ist = (hhmm) => new Date(`2026-12-16T${hhmm}:00+05:30`)

test('the time of day is read in India, whatever the server clock says', () => {
  assert.equal(minuteInIndia(new Date('2026-12-16T04:30:00Z')), 600)
  assert.equal(minuteInIndia(new Date('2026-12-15T18:30:00Z')), 0)
})

test('calls are allowed inside the window and not outside it', () => {
  const none = { today: 0, week: 0 }
  assert.equal(problemWith(DEFAULTS, ist('10:00'), none), null)
  assert.equal(problemWith(DEFAULTS, ist('18:59'), none), null)
  for (const time of ['09:59', '19:00', '23:00', '03:00']) assert.match(problemWith(DEFAULTS, ist(time), none), /between 10:00 AM and 7:00 PM/, time)
})

test('a number is not called more often than the limits', () => {
  assert.match(problemWith(DEFAULTS, ist('11:00'), { today: 1, week: 1 }), /today/)
  assert.match(problemWith(DEFAULTS, ist('11:00'), { today: 0, week: 3 }), /7 days/)
  assert.equal(problemWith({ ...DEFAULTS, perDay: 2 }, ist('11:00'), { today: 1, week: 2 }), null)
})

test('a business can make the rules stricter but never wider than the ceiling', () => {
  assert.equal(settingsProblem(DEFAULTS), null)
  assert.equal(settingsProblem({ from: 540, to: 1260, perDay: 3, perWeek: 10 }), null)
  for (const change of [{ from: 539 }, { to: 1261 }, { from: 1140 }, { perDay: 0 }, { perDay: 4 }, { perWeek: 11 }, { perDay: 3, perWeek: 2 }, { from: 600.5 }, { from: NaN }])
    assert.ok(settingsProblem({ ...DEFAULTS, ...change }), JSON.stringify(change))
})
