import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callStates, isFinished, statusFor, activeStates } from '../../lib/call-state.ts'

test('the seven states', () => {
  assert.deepEqual([...callStates], ['CREATED', 'QUEUED', 'RINGING', 'ACTIVE', 'COMPLETED', 'FAILED', 'CANCELLED'])
  assert.deepEqual(callStates.filter(isFinished), ['COMPLETED', 'FAILED', 'CANCELLED'])
  assert.deepEqual([...activeStates], ['CREATED', 'QUEUED', 'RINGING', 'ACTIVE'])
})

test('a call that has not ended is never shown as completed', () => {
  for (const state of activeStates) assert.notEqual(statusFor(state), 'Completed')
  assert.equal(statusFor('COMPLETED'), 'Completed')
  assert.equal(statusFor('FAILED'), 'Failed')
  assert.equal(statusFor('CANCELLED'), 'Cancelled')
})
