import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULTS, indiaToday, minuteInIndia, problemWith, settingsProblem } from '../../lib/calling-rules.ts'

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

test('the day is read in India: 8 PM UTC on Thursday is already Friday morning there', () => {
  assert.deepEqual(indiaToday(new Date('2026-12-24T20:00:00Z')), { weekday: 4, date: '2026-12-25' }) // Monday is 0, so Friday is 4
  assert.deepEqual(indiaToday(new Date('2026-12-16T04:30:00Z')), { weekday: 2, date: '2026-12-16' }) // a Wednesday
})

test('a day the business does not call on is refused, and the other days are not', () => {
  const none = { today: 0, week: 0 }
  const noWednesdays = { ...DEFAULTS, closedDays: 1 << 2 } // Monday first, so bit 2 is Wednesday
  assert.match(problemWith(noWednesdays, ist('11:00'), none), /Wednesdays/)
  assert.equal(problemWith(noWednesdays, new Date('2026-12-17T11:00:00+05:30'), none), null) // Thursday
  assert.equal(problemWith({ ...DEFAULTS, closedDays: 0 }, ist('11:00'), none), null)
})

test('a holiday the business listed is refused, by the Indian date', () => {
  const none = { today: 0, week: 0 }
  const settings = { ...DEFAULTS, holidays: ['2026-12-25'] }
  assert.match(problemWith(settings, new Date('2026-12-25T11:00:00+05:30'), none), /2026-12-25/)
  assert.equal(problemWith(settings, new Date('2026-12-24T11:00:00+05:30'), none), null)
  assert.equal(problemWith(settings, new Date('2026-12-26T11:00:00+05:30'), none), null)
})

test('the days and holidays a business may set have limits', () => {
  assert.equal(settingsProblem({ ...DEFAULTS, closedDays: 126, holidays: ['2026-12-25', '2027-01-26'] }), null)
  for (const change of [{ closedDays: 127 }, { closedDays: -1 }, { closedDays: 1.5 }, { closedDays: 'x' }])
    assert.match(settingsProblem({ ...DEFAULTS, ...change }), /day/i, JSON.stringify(change))
  for (const holidays of [['2026-13-01'], ['2026-02-30'], ['25-12-2026'], ['x'], [5], 'x'])
    assert.match(settingsProblem({ ...DEFAULTS, holidays }), /holiday/i, JSON.stringify(holidays))
  const many = Array.from({ length: 61 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10))
  assert.match(settingsProblem({ ...DEFAULTS, holidays: many }), /60/)
})
