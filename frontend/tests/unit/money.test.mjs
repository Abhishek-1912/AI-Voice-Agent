import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseRupees, rupees } from '../../lib/money.ts'

test('rupees typed by a person become paise', () => {
  assert.equal(parseRupees('1500'), 150000)
  assert.equal(parseRupees(' 1,500.5 '), 150050)
  assert.equal(parseRupees('₹2,00,000.75'), 20000075)
})

test('nothing, zero, negative, too many decimals and too much are refused', () => {
  for (const typed of ['', '0', '0.00', '-5', '12.345', 'ten', '1e5', '10000001']) assert.equal(parseRupees(typed), null, typed)
})

test('paise are shown as rupees in the Indian style', () => {
  assert.equal(rupees(0), '₹0')
  assert.equal(rupees(20000075), '₹2,00,000.75')
  assert.equal(rupees(150000), '₹1,500')
})
