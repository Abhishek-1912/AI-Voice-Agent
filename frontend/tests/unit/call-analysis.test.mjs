import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analysisOf } from '../../lib/call-analysis-values.ts'

test('only values from the lists are kept', () => {
  assert.deepEqual(analysisOf({ intent: 'Booking', sentiment: 'Neutral', score: 0 }), { intent: 'Booking', sentiment: 'Neutral', qualityScore: 0 })
  for (const bad of [{}, { intent: 'x', sentiment: 1, score: 101 }, { score: 7.5 }, { score: '80' }])
    assert.deepEqual(analysisOf(bad), { intent: null, sentiment: null, qualityScore: null })
})
