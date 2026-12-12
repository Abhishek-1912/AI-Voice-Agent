import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { FRONTEND, start } from './harness.mjs'

let t
before(async () => (t = await start()), { timeout: 120_000 })
after(() => t.stop())

const VOICE = 'http://127.0.0.1:8799'

test('both services say they are alive and ready without a secret, and nothing more', async () => {
  assert.deepEqual((await t.request('/api/health')).json, { status: 'ok' })
  assert.deepEqual((await t.request('/api/health/ready')).json, { status: 'ok', database: 'ok', queue: 'ok', voice: 'ok', migration: '005_voice_infrastructure.sql' })
  assert.equal((await fetch(`${VOICE}/health`)).status, 200)
  assert.equal((await (await fetch(`${VOICE}/health/ready`)).json()).status, 'ok')
  assert.equal((await fetch(`${VOICE}/live/transcript/x`)).status, 403)
})

test('without the voice service the website is degraded, not down', async () => {
  await t.stopVoice()
  const answer = await t.request('/api/health/ready')
  assert.equal(answer.status, 200)
  assert.deepEqual([answer.json.status, answer.json.voice], ['degraded', 'unreachable'])
  await t.startVoice()
})

test('the logs are JSON events that hold no names, numbers or words from calls', async () => {
  const who = await t.business('logs')
  const lead = await t.one(`insert into leads (workspace_id, name, phone, consent) values ($1, 'Zzyzx Person', '+919812312312', 'Verified') returning id`, [who.id])
  const browser = t.call(who, { hold: 4, leadId: lead.id })
  const { callId } = await browser.started
  await browser.left
  await t.finished(callId)
  const log = readFileSync(path.join(t.data, 'servers.log'), 'utf8')
  const events = log.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
  for (const name of ['service.started', 'call.started', 'call.ended']) assert.ok(events.some((e) => e.event === name), name)
  assert.equal(events.find((e) => e.event === 'call.ended' && e.callId === callId).workspaceId, who.id)
  assert.equal(/Zzyzx|9812312312|tomorrow at 5 pm|medical records/.test(log), false)
  assert.equal(/CandidatePair/.test(log), false) // connection logs carry callers' network addresses
})

test('the website refuses to start with a weak setting and names it without printing it', async () => {
  const app = spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', '3101'], {
    cwd: FRONTEND,
    env: { ...process.env, BETTER_AUTH_SECRET: 'weak-secret-value', MAIL_OUTBOX: t.data },
  })
  let output = ''
  for (const stream of [app.stdout, app.stderr]) stream.on('data', (chunk) => (output += chunk))
  const stop = setTimeout(() => app.kill('SIGKILL'), 30_000)
  const code = await new Promise((resolve) => app.once('exit', resolve))
  clearTimeout(stop)
  assert.equal(code, 1, output)
  assert.match(output, /BETTER_AUTH_SECRET must be at least 32 characters/)
  assert.equal(output.includes('weak-secret-value'), false)
})
