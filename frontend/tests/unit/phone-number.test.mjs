import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatNumber, normalizeNumber, signBody, validSignature } from '../../lib/phone-number.ts'

test('a typed number becomes +country digits', () => {
  assert.equal(normalizeNumber('98765 43210'), '+919876543210')
  assert.equal(normalizeNumber('+91 98765-43210'), '+919876543210')
  assert.equal(normalizeNumber('(91) 98765 43210'), '+919876543210')
  assert.equal(normalizeNumber('919876543210'), '+919876543210')
  assert.equal(normalizeNumber('+1 415 555 0100'), '+14155550100')
})

test('anything that is not a whole phone number is refused', () => {
  for (const typed of ['', '12345', '0987654321', '5876543210', 'call me', '+0 123456789', '+91 98765 4321x', '9'.repeat(16), '+', '98765432101']) assert.equal(normalizeNumber(typed), null, typed)
})

test('an Indian number is shown in two groups', () => {
  assert.equal(formatNumber('+919876543210'), '+91 98765 43210')
  assert.equal(formatNumber('+14155550100'), '+14155550100')
})

test('a provider call is trusted only with the right signature of the exact body', () => {
  const body = '{"to":"+919876543210"}'
  const good = signBody('secret-1', body)
  assert.equal(validSignature('secret-1', body, good), true)
  assert.equal(validSignature('secret-1', body + ' ', good), false)
  assert.equal(validSignature('secret-2', body, good), false)
  assert.equal(validSignature('secret-1', body, null), false)
  assert.equal(validSignature('secret-1', body, 'abc'), false)
  // No secret set means nobody is trusted, not everybody.
  assert.equal(validSignature('', body, signBody('', body)), false)
})
