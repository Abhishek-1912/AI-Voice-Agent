import assert from 'node:assert/strict'
import { test } from 'node:test'
import { paymentMode } from '../../lib/payment-mode.ts'

const keys = { RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w' }

test('online payment is off unless a mode is chosen and the keys match it', () => {
  assert.equal(paymentMode({}), null)
  assert.equal(paymentMode({ ...keys, RAZORPAY_KEY_ID: 'rzp_test_a' }), null)
  assert.equal(paymentMode({ ...keys, PAYMENTS: 'test', RAZORPAY_KEY_ID: 'rzp_test_a' }), 'test')
  assert.equal(paymentMode({ ...keys, PAYMENTS: 'live', RAZORPAY_KEY_ID: 'rzp_live_a' }), 'live')
  assert.equal(paymentMode({ ...keys, PAYMENTS: 'live', RAZORPAY_KEY_ID: 'rzp_test_a' }), null)
  assert.equal(paymentMode({ ...keys, PAYMENTS: 'test', RAZORPAY_KEY_ID: 'rzp_live_a' }), null)
  assert.equal(paymentMode({ PAYMENTS: 'test', RAZORPAY_KEY_ID: 'rzp_test_a', RAZORPAY_KEY_SECRET: 's' }), null)
})
