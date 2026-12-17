import assert from 'node:assert/strict'
import { test } from 'node:test'
import { patternsOf } from '../../lib/call-patterns.ts'

// India is 5 hours 30 minutes ahead of UTC. 2026-12-20 is a Sunday.
const call = (utc, phone = '9876543210', contact = 'Asha') => ({ startedAt: new Date(utc), phone, contact })
const hours = { opens: 540, closes: 1260, closedDays: 0 } // 9:00 AM to 9:00 PM, open every day

test('nothing yet gives zeros and no busiest hour', () => {
  const p = patternsOf([], hours)
  assert.equal(p.total, 0)
  assert.equal(p.afterHours, 0)
  assert.equal(p.busiest, null)
  assert.deepEqual(p.repeat, [])
  assert.equal(p.byHour.length, 24)
  assert.ok(p.byHour.every((n) => n === 0))
})

test('a call before opening or from closing time on counts as after hours, in India time', () => {
  const p = patternsOf(
    [
      call('2026-12-17T03:29:00Z'), // 8:59 AM, before opening
      call('2026-12-17T03:30:00Z'), // 9:00 AM, open
      call('2026-12-17T15:29:00Z'), // 8:59 PM, open
      call('2026-12-17T15:30:00Z'), // 9:00 PM, closed
    ],
    hours,
  )
  assert.equal(p.total, 4)
  assert.equal(p.afterHours, 2)
})

test('the day is the Indian day: 7 PM UTC on Saturday is after midnight on Sunday', () => {
  const sundayClosed = { ...hours, closedDays: 1 << 6 } // Monday first, so bit 6 is Sunday
  const p = patternsOf([call('2026-12-19T19:00:00Z'), call('2026-12-19T10:00:00Z')], sundayClosed)
  assert.equal(p.afterHours, 1) // only the 12:30 AM Sunday one; 3:30 PM Saturday is open
  assert.equal(p.byHour[0], 1)
  assert.equal(p.byHour[15], 1)
})

test('a closed day makes every call that day after hours', () => {
  const sundayClosed = { ...hours, closedDays: 1 << 6 }
  const p = patternsOf([call('2026-12-20T05:30:00Z'), call('2026-12-21T05:30:00Z')], sundayClosed) // Sunday 11:00, Monday 11:00
  assert.equal(p.afterHours, 1)
})

test('the busiest hour is the one with most calls, the earlier one on a tie', () => {
  const p = patternsOf([call('2026-12-17T05:00:00Z'), call('2026-12-17T05:10:00Z'), call('2026-12-17T07:00:00Z'), call('2026-12-17T07:20:00Z')], hours)
  assert.deepEqual(p.busiest, { hour: 10, calls: 2 }) // 10:30 AM and 12:30 PM, two each: earlier wins
  assert.equal(p.byHour[10], 2)
  assert.equal(p.byHour[12], 2)
})

test('repeat callers are numbers that called twice or more, however the number is written', () => {
  const p = patternsOf(
    [
      call('2026-12-10T05:00:00Z', '98765 43210', 'Asha'),
      call('2026-12-11T05:00:00Z', '+919876543210', 'Asha K'),
      call('2026-12-12T05:00:00Z', '9876543210', 'Asha K'),
      call('2026-12-12T06:00:00Z', '9000000001', 'Ravi'),
      call('2026-12-12T07:00:00Z', '9000000002', 'Meena'),
      call('2026-12-13T07:00:00Z', '9000000002', 'Meena'),
    ],
    hours,
  )
  assert.deepEqual(
    p.repeat.map((r) => [r.contact, r.calls]),
    [
      ['Asha K', 3], // the newest name for that number
      ['Meena', 2],
    ],
  )
})

test('only the five most frequent repeat callers are listed', () => {
  const rows = []
  for (let n = 1; n <= 7; n++) for (let k = 0; k < 2; k++) rows.push(call(`2026-12-1${k}T05:00:00Z`, `900000000${n}`, `Person ${n}`))
  assert.equal(patternsOf(rows, hours).repeat.length, 5)
})

test('a number with no digits cannot be a repeat caller', () => {
  const p = patternsOf([call('2026-12-10T05:00:00Z', '', 'Unknown'), call('2026-12-11T05:00:00Z', '', 'Unknown')], hours)
  assert.deepEqual(p.repeat, [])
  assert.equal(p.total, 2)
})
