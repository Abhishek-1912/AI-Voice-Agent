import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hookUrlProblem, isPublicIp } from '../../lib/hook-address.ts'

test('only public addresses count as public', () => {
  for (const ip of ['0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', 'fc00::1', 'fe80::1', 'ff02::1', 'not an address'])
    assert.equal(isPublicIp(ip), false, ip)
  for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111']) assert.equal(isPublicIp(ip), true, ip)
})

test('a web address must be public https without a password', () => {
  for (const url of ['not a link', 'http://example.com/x', 'ftp://example.com', 'https://user:pass@example.com', 'https://localhost/x', 'https://app.local/x',
    'https://127.0.0.1/x', 'https://[::1]/x', 'https://2130706433/x', `https://example.com/${'a'.repeat(2000)}`])
    assert.equal(typeof hookUrlProblem(url), 'string', url)
  assert.equal(hookUrlProblem('https://hooks.zapier.com/hooks/catch/1/abc'), null)
})

test('this computer is allowed only when asked for, as the tests do', () => {
  assert.equal(hookUrlProblem('http://127.0.0.1:4000/x', true), null)
  assert.equal(typeof hookUrlProblem('http://example.com/x', true), 'string')
})
