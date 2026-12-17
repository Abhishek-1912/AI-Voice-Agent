// Incoming phone calls through Plivo. A scripted Plivo signs its requests the way Plivo's own SDK does and streams
// 8 kHz mu-law audio over a WebSocket. No phone company and no real phone are involved.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { existsSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import { APP, start } from './harness.mjs'

const TOKEN = 'plivo-test-token'
const STREAM = 'ws://127.0.0.1:8799/plivo/stream'
const NUMBER = '+919876543210'
let t, a

before(
  async () => {
    t = await start({ CALL_PRICE_PAISE: '600', PLIVO_AUTH_TOKEN: TOKEN, voiceEnv: { PLIVO_AUTH_TOKEN: TOKEN, PLIVO_STREAM_URL: STREAM } })
    a = await t.business('phone')
    await t.db.query(`insert into agent_channels (workspace_id, channel, agent_id) values ($1, 'phone', $2)`, [a.id, a.callerId])
    await t.db.query(`insert into phone_numbers (workspace_id, number, status) values ($1, $2, 'active')`, [a.id, NUMBER])
    await t.db.query(`insert into wallet_entries (workspace_id, amount_paise, kind, ref) values ($1, 100000, 'credit', 'plivo-test')`, [a.id])
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const sign = (text, nonce, token = TOKEN) => createHmac('sha256', token).update(`${text}.${nonce}`).digest('base64')
let nonces = 0

/** Plivo asking what to do with a call. Its POST signature covers the address, "?" and each name and value in order. */
async function answer(params, { token = TOKEN, signature, path = '/api/telephony/plivo/answer' } = {}) {
  const nonce = `n${++nonces}`
  const text = `${APP}${path}?${Object.keys(params).sort().map((k) => k + params[k]).join('')}`
  return t.request(path, {
    method: 'POST',
    body: new URLSearchParams(params).toString(),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Plivo-Signature-V3': signature ?? sign(text, nonce, token),
      'X-Plivo-Signature-V3-Nonce': nonce,
    },
  })
}
const incoming = (changes = {}) => ({ CallUUID: `uuid-${nonces}`, From: '919000000055', To: NUMBER.slice(1), Direction: 'inbound', ...changes })
const streamUrl = (xml) => xml.match(/<Stream [^>]*>([^<]+)<\/Stream>/)?.[1]
const callCount = async () => (await t.one('select count(*)::int as n from calls')).n
const lastCall = () => t.one('select * from calls where workspace_id = $1 order by id desc limit 1', [a.id])

/** Plivo opening the audio stream. Resolves once it is open or refused. */
function connect(url, { token = TOKEN, unsigned = false } = {}) {
  const nonce = `w${++nonces}`
  const headers = unsigned ? {} : { 'X-Plivo-Signature-V3': sign(url, nonce, token), 'X-Plivo-Signature-V3-Nonce': nonce }
  const socket = new WebSocket(url, { headers })
  const got = []
  socket.addEventListener('message', (event) => got.push(JSON.parse(event.data)))
  const closed = new Promise((resolve) => socket.addEventListener('close', resolve, { once: true }))
  const opened = new Promise((resolve) => {
    socket.addEventListener('open', () => resolve(true), { once: true })
    socket.addEventListener('error', () => resolve(false), { once: true })
  })
  return { socket, got, closed, opened }
}

/** Sends Plivo's start event and then silence, 20 ms at a time, until told to stop. */
async function speak(line) {
  assert.equal(await line.opened, true, 'the stream was refused')
  line.socket.send(JSON.stringify({ event: 'start', start: { streamId: 's1', callId: 'uuid-x', mediaFormat: { encoding: 'audio/x-mulaw', sampleRate: 8000 } } }))
  const payload = Buffer.alloc(160, 0xff).toString('base64')
  const timer = setInterval(() => line.socket.readyState === 1 && line.socket.send(JSON.stringify({ event: 'media', streamId: 's1', media: { track: 'inbound', payload } })), 20)
  line.closed.then(() => clearInterval(timer))
}

describe('Plivo calls', { timeout: 200_000 }, () => {
  test('a signed call to a business number is answered, carried as 8 kHz audio, saved and charged', async () => {
    const reply = await answer(incoming())
    assert.equal(reply.status, 200, reply.text)
    assert.match(reply.text, /<Stream bidirectional="true" keepCallAlive="true" contentType="audio\/x-mulaw;rate=8000">/)
    const line = connect(streamUrl(reply.text))
    await speak(line)
    await t.waitFor(async () => line.got.some((m) => m.event === 'playAudio'), 'the AI to speak', 20_000)
    const played = line.got.find((m) => m.event === 'playAudio')
    assert.deepEqual([played.media.contentType, played.media.sampleRate, played.streamId], ['audio/x-mulaw', 8000, 's1'])
    await new Promise((resolve) => setTimeout(resolve, 4000))
    line.socket.close()
    const call = await t.finished((await lastCall()).id)
    assert.deepEqual(
      [call.state, call.channel, call.direction, call.is_test, call.phone, call.campaign],
      ['COMPLETED', 'phone', 'Inbound', false, '+919000000055', 'Incoming call'],
    )
    assert.ok(call.duration_sec >= 3, `${call.duration_sec}s`)
    const charged = await t.one(`select amount_paise::int as paise from wallet_entries where kind = 'call' and ref = $1`, [call.session_id])
    assert.ok(charged.paise < 0, 'the call was not charged')
    assert.ok(call.transcript.length > 0 && call.summary)
    assert.match(t.spoken()[0], /AI assistant\. This call is being recorded\./)
    await t.waitFor(async () => existsSync(t.recording(call.session_id)), 'the recording')
  })

  test('a request Plivo did not sign starts nothing', async () => {
    const before = await callCount()
    assert.equal((await answer(incoming(), { token: 'someone-else' })).status, 403)
    assert.equal((await answer(incoming(), { signature: '' })).status, 403)
    assert.equal(await callCount(), before)
  })

  test('the audio address needs a signature and works once', async () => {
    const url = streamUrl((await answer(incoming())).text)
    for (const options of [{ unsigned: true }, { token: 'someone-else' }]) assert.equal(await connect(url, options).opened, false)
    const unknown = connect(`${STREAM}/made-up-address`)
    assert.equal(await unknown.opened, false)
    const first = connect(url)
    await speak(first)
    assert.equal(await connect(url).opened, false, 'the same address was accepted twice')
    first.socket.close()
    await t.finished((await lastCall()).id)
  })

  test('a number nobody has is told so, without a call', async () => {
    const before = await callCount()
    const reply = await answer(incoming({ To: '919999999999' }))
    assert.equal(reply.status, 200)
    assert.match(reply.text, /<Speak>[^<]+<\/Speak>/)
    assert.doesNotMatch(reply.text, /<Stream/)
    assert.equal(await callCount(), before)
  })

  test('an empty wallet is refused without saying why to the caller', async () => {
    await t.db.query(`insert into wallet_entries (workspace_id, amount_paise, kind, ref)
      select $1, -coalesce(sum(amount_paise), 0), 'credit', 'plivo-empty' from wallet_entries where workspace_id = $1`, [a.id])
    const reply = await answer(incoming())
    assert.match(reply.text, /<Speak>/)
    assert.doesNotMatch(reply.text, /wallet|balance|<Stream/i)
    await t.db.query(`insert into wallet_entries (workspace_id, amount_paise, kind, ref) values ($1, 100000, 'credit', 'plivo-again')`, [a.id])
  })

  test('an answered call whose audio never arrives ends free of charge', async () => {
    const reply = await answer(incoming())
    assert.match(reply.text, /<Stream/)
    const call = await t.finished((await lastCall()).id, 30_000)
    assert.deepEqual([call.state, call.duration_sec], ['FAILED', 0])
    assert.equal((await t.rows(`select 1 from wallet_entries where kind = 'call' and ref = $1`, [call.session_id])).length, 0)
    assert.equal(await connect(streamUrl(reply.text)).opened, false)
  })
})
