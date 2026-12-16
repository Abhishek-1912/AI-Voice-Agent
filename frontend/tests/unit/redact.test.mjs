import assert from 'node:assert/strict'
import { test } from 'node:test'
import { redact, redactLines } from '../../lib/redact.ts'

const gone = (text, secret) => {
  const out = redact(text)
  assert.ok(!out.includes(secret), `${secret} is still in: ${out}`)
  assert.match(out, /\[hidden\]/)
}

test('card numbers are hidden, however they are spaced', () => {
  gone('my card is 4111 1111 1111 1111 ok', '1111 1111')
  gone('4111-1111-1111-1111', '1111')
  gone('card 5500005555555559', '5500005555555559')
})

test('Aadhaar and PAN are hidden', () => {
  gone('my aadhaar is 2345 6789 0123', '6789')
  gone('आधार 234567890123', '234567890123')
  gone('number 4991 1866 5246 here', '1866') // passes the Aadhaar check digit, with no word near it
  gone('PAN ABCDE1234F', 'ABCDE1234F')
})

test('OTP, CVV, PIN and passwords are hidden, also in Telugu and Hindi and in their own digits', () => {
  gone('the OTP is 482913', '482913')
  gone('cvv 123', '123')
  gone('my ATM pin is 4 5 6 7', '4 5 6 7')
  gone('నా ఓటీపీ 4829', '4829')
  gone('मेरा ओटीपी ४८२९१३ है', '४८२९१३')
  gone('password is 99887766', '99887766')
})

test('phone numbers, times, dates, prices and postal codes stay', () => {
  for (const text of [
    'call me on +91 98765 43210',
    'my number is 9876543210',
    '919876543210',
    'five pm on 16-12-2026 at 10:30',
    'the budget is 4500000 rupees',
    'pin code 500081',
    'pincode is 500081',
    'order 12345678',
  ])
    assert.equal(redact(text), text)
})

test('an answer to a question about an OTP is hidden in the next line', () => {
  const lines = redactLines([
    { speaker: 'AI', text: 'Can you tell me the OTP?', t: '0:01' },
    { speaker: 'Caller', text: 'yes 482913', t: '0:04' },
    { speaker: 'Caller', text: 'and book 1600 hours', t: '0:09' },
  ])
  assert.equal(lines[1].text, 'yes [hidden]')
  assert.equal(lines[2].text, 'and book 1600 hours')
  assert.equal(lines[1].speaker, 'Caller')
})

test('hiding twice changes nothing more, and empty text is fine', () => {
  const once = redact('OTP 482913 card 4111111111111111')
  assert.equal(redact(once), once)
  assert.equal(redact(''), '')
})
