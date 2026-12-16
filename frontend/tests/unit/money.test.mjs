import assert from 'node:assert/strict'
import { test } from 'node:test'
import { affordableSeconds, callCost, lowBalanceBelow, parsePrice, parseRupees, pricePerMinute, rupees, STANDARD_PRICE } from '../../lib/money.ts'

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

test('a call costs its seconds at the price, rounded up to a paisa', () => {
  assert.equal(callCost(60, 600), 600)
  assert.equal(callCost(30, 600), 300)
  assert.equal(callCost(1, 600), 10)
  assert.equal(callCost(7, 650), 76)
  assert.equal(callCost(0, 600), 0)
  assert.equal(callCost(120, 0), 0)
})

test('the balance pays for whole seconds, and never for more than it holds', () => {
  assert.equal(affordableSeconds(10000, 600), 1000)
  assert.equal(affordableSeconds(0, 600), 0)
  assert.equal(affordableSeconds(-50, 600), 0)
  assert.equal(affordableSeconds(5, 650), 0)
  for (const [balance, price] of [[10000, 600], [1234, 650], [99, 700]]) assert.ok(callCost(affordableSeconds(balance, price), price) <= balance)
})

test('the price is the business’s own, else the setting, else the standard one', () => {
  assert.equal(pricePerMinute(null, {}), STANDARD_PRICE)
  assert.equal(pricePerMinute(null, { CALL_PRICE_PAISE: '500' }), 500)
  assert.equal(pricePerMinute(null, { CALL_PRICE_PAISE: '0' }), 0)
  assert.equal(pricePerMinute(null, { CALL_PRICE_PAISE: 'free' }), STANDARD_PRICE)
  assert.equal(pricePerMinute(450, { CALL_PRICE_PAISE: '500' }), 450)
  assert.equal(pricePerMinute(0, { CALL_PRICE_PAISE: '500' }), 0)
})

test('a typed price may be empty (standard) or zero (free), but not negative or odd', () => {
  assert.deepEqual(parsePrice(''), { ok: true, paise: null })
  assert.deepEqual(parsePrice(' ₹6.50 '), { ok: true, paise: 650 })
  assert.deepEqual(parsePrice('0'), { ok: true, paise: 0 })
  for (const typed of ['-1', 'six', '6.555', '1001']) assert.equal(parsePrice(typed).ok, false, typed)
})

test('a balance is low when it pays for fewer than 10 minutes, unless the setting or a free price says otherwise', () => {
  assert.equal(lowBalanceBelow(600, {}), 6000)
  assert.equal(lowBalanceBelow(600, { LOW_BALANCE_MINUTES: '5' }), 3000)
  assert.equal(lowBalanceBelow(600, { LOW_BALANCE_MINUTES: '0' }), 0)
  assert.equal(lowBalanceBelow(600, { LOW_BALANCE_MINUTES: 'many' }), 6000)
  assert.equal(lowBalanceBelow(0, {}), 0)
})
