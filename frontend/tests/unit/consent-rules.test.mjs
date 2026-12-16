import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evidenceFrom, todayInIndia } from '../../lib/consent-rules.ts'

const today = '2026-12-16'
const good = { method: 'phone_call', wording: 'Yes, you may call me about your flats.', obtainedOn: '2026-12-10' }

test('consent that was given needs how, what they agreed to and when', () => {
  assert.deepEqual(evidenceFrom('granted', good, today), { ok: true, evidence: good })
  for (const [change, message] of [
    [{ method: '' }, /how/i],
    [{ method: 'guess' }, /how/i],
    [{ wording: '   ' }, /agreed to/i],
    [{ wording: 'x'.repeat(501) }, /500/],
    [{ obtainedOn: '16/12/2026' }, /date/i],
    [{ obtainedOn: '2026-02-30' }, /date/i],
    [{ obtainedOn: '2026-12-17' }, /future/i],
    [{ obtainedOn: '1999-01-01' }, /date/i],
  ]) {
    const result = evidenceFrom('granted', { ...good, ...change }, today)
    assert.equal(result.ok, false, JSON.stringify(change))
    assert.match(result.error, message)
  }
})

test('the date may be left out and then means today', () => {
  assert.equal(evidenceFrom('granted', { ...good, obtainedOn: '' }, today).evidence.obtainedOn, today)
})

test('withdrawing needs how, but not the words', () => {
  assert.equal(evidenceFrom('withdrawn', { method: 'phone_call', wording: '', obtainedOn: '' }, today).ok, true)
  assert.equal(evidenceFrom('withdrawn', { method: '', wording: '', obtainedOn: '' }, today).ok, false)
})

test('today is the date in India, also late at night in UTC', () => {
  assert.equal(todayInIndia(new Date('2026-12-15T20:00:00Z')), '2026-12-16')
  assert.equal(todayInIndia(new Date('2026-12-15T10:00:00Z')), '2026-12-15')
})
