// The Redis that start.sh runs on your own computer asks for a password.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../../../scripts/local-redis.sh', import.meta.url))
const started = []
const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
const cli = (port, args, password) =>
  spawnSync('redis-cli', ['-p', String(port), ...args], { env: { PATH: process.env.PATH, ...(password && { REDISCLI_AUTH: password }) }, encoding: 'utf8' }).stdout.trim()
const run = (folder, port) => spawnSync('sh', [script, folder, String(port)], { encoding: 'utf8' })

async function upAt(port, password) {
  for (let i = 0; i < 50 && !/PONG|NOAUTH/.test(cli(port, ['ping'], password)); i++) await sleep(100)
}

after(() => {
  for (const { port, folder } of started) {
    let password
    try {
      password = readFileSync(path.join(folder, 'password'), 'utf8').trim()
    } catch {}
    cli(port, ['shutdown', 'nosave'], password)
    rmSync(folder, { recursive: true, force: true })
  }
})

test('a new Redis gets a password that stays the same and is private', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'redis-'))
  const port = await freePort()
  started.push({ port, folder })
  const first = run(folder, port)
  assert.equal(first.status, 0, first.stderr)
  const password = readFileSync(path.join(folder, 'password'), 'utf8').trim()
  await upAt(port, password)
  assert.ok(password.length >= 32)
  assert.equal(statSync(path.join(folder, 'password')).mode & 0o777, 0o600)
  assert.equal(first.stdout.trim(), `redis://:${password}@127.0.0.1:${port}/0`)
  assert.match(cli(port, ['ping']), /NOAUTH/)
  assert.equal(cli(port, ['ping'], password), 'PONG')
  assert.equal(execFileSync('ps', ['-axo', 'command'], { encoding: 'utf8' }).includes(password), false)
  assert.equal(run(folder, port).stdout, first.stdout)
})

test('a Redis already running without a password is left alone, with a warning', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'redis-'))
  const port = await freePort()
  started.push({ port, folder })
  execFileSync('redis-server', ['--port', String(port), '--bind', '127.0.0.1', '--dir', folder, '--save', '', '--daemonize', 'yes'])
  await upAt(port)
  const result = run(folder, port)
  assert.equal(result.status, 0)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /without a password/)
  assert.equal(cli(port, ['ping']), 'PONG')
})
