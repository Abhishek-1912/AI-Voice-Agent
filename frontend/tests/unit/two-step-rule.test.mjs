import assert from 'node:assert/strict'
import { test } from 'node:test'
import { needsTwoStep } from '../../lib/two-step-rule.ts'

test('two-step login is needed unless the local switch is on', () => {
  assert.equal(needsTwoStep({}), true)
  assert.equal(needsTwoStep({ NODE_ENV: 'development' }), true)
  assert.equal(needsTwoStep({ NODE_ENV: 'development', ADMIN_SKIP_TWO_STEP: '1' }), false)
  assert.equal(needsTwoStep({ NODE_ENV: 'test', ADMIN_SKIP_TWO_STEP: '1' }), false)
})

test('the switch is ignored on the live website, and only the exact value counts', () => {
  assert.equal(needsTwoStep({ NODE_ENV: 'production', ADMIN_SKIP_TWO_STEP: '1' }), true)
  for (const value of ['', '0', 'true', 'yes', ' 1']) assert.equal(needsTwoStep({ NODE_ENV: 'development', ADMIN_SKIP_TWO_STEP: value }), true, value)
})
