// The relay for callers who cannot reach the voice service directly: who gets its passwords, and a call through it.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { promisify } from 'node:util'
import { start } from './harness.mjs'

const secret = randomBytes(24).toString('hex')
const ice = (t, who) => t.request('/api/live-call', { method: 'POST', cookie: who?.cookie, body: { action: 'ice' } })
const relayed = async (t, who) => {
  const browser = t.call(who, { relay: true, hold: 4 })
  const connected = await browser.audio
  await browser.left
  const found = (key) => browser.output.find((line) => key in line)?.[key]
  return { connected, addresses: found('relayAddresses'), heard: found('framesHeard') }
}

describe('through a TURN server', { timeout: 200_000 }, () => {
  let t, a
  before(
    async () => {
      t = await start({ turn: { secret } })
      a = await t.business('alpha')
    },
    { timeout: 120_000 },
  )
  after(() => t.stop())

  test('a signed-in business gets a password that expires, never the secret', async () => {
    const answer = await ice(t, a)
    assert.equal(answer.status, 200)
    const server = answer.json.iceServers.find((s) => String(s.urls).includes('turn:'))
    const [expires, label] = server.username.split(':')
    assert.ok(Number(expires) > Date.now() / 1000 + 60 && Number(expires) < Date.now() / 1000 + 2 * 3600)
    assert.equal(label, String(a.id))
    assert.equal(server.credential, createHmac('sha1', secret).update(server.username).digest('base64'))
    assert.doesNotMatch(answer.text, new RegExp(secret))
  })

  test('someone not signed in gets nothing', async () => {
    const answer = await ice(t)
    assert.notEqual(answer.status, 200)
    assert.doesNotMatch(answer.text, /turn:/)
  })

  test('the relay passes traffic to our own server and nowhere else', async () => {
    const server = (await ice(t, a)).json.iceServers.find((s) => String(s.urls).includes('turn:'))
    const port = String(server.urls).match(/:(\d+)(\?|$)/)[1]
    const backend = new URL('../../../backend/', import.meta.url).pathname.replaceAll('%20', ' ')
    const asked = ['127.0.0.1', '8.8.8.8', '93.184.216.34', '10.0.0.5', '169.254.169.254']
    // Not the blocking kind: this process has to keep reading what the relay writes.
    const { stdout } = await promisify(execFile)(`${backend}.venv/bin/python`, ['tests/turn_peers.py', port, server.username, server.credential, ...asked], { cwd: backend, timeout: 30_000 })
    assert.deepEqual(stdout.trim().split('\n'), ['allowed', 'refused', 'refused', 'refused', 'refused'])
  })

  test('the relay has room for every call the servers carry', async () => {
    const server = (await ice(t, a)).json.iceServers.find((s) => String(s.urls).includes('turn:'))
    const port = String(server.urls).match(/:(\d+)(\?|$)/)[1]
    const backend = new URL('../../../backend/', import.meta.url).pathname.replaceAll('%20', ' ')
    // Six calls of one business, each asking over two addresses from a computer with two networks, and more to spare.
    const { stdout } = await promisify(execFile)(`${backend}.venv/bin/python`, ['tests/turn_peers.py', port, server.username, server.credential, '--many=48'], { cwd: backend, timeout: 30_000 })
    assert.equal(stdout.trim(), '48')
  })

  test('a call with only relayed paths connects and carries sound', async () => {
    const call = await relayed(t, a)
    assert.ok(call.addresses >= 1, 'the voice service offered no relay address')
    assert.equal(call.connected, true)
    assert.ok(call.heard > 50, `audio frames heard: ${call.heard}`)
  })
})

describe('with the wrong TURN secret', { timeout: 200_000 }, () => {
  test('a relay-only call cannot connect', async () => {
    const t = await start({ turn: { secret, serverSecret: 'something-else-entirely' } })
    try {
      const call = await relayed(t, await t.business('beta'))
      assert.notEqual(call.connected, true)
    } finally {
      await t.stop()
    }
  })
})
