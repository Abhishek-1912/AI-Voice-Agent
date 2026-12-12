// Backups of the database and Redis, and proof that they can be put back.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { FRONTEND, start } from './harness.mjs'

const ROOT = path.join(FRONTEND, '..')
const HOMEBREW = '/opt/homebrew/opt/postgresql@16/bin'
let t, a, folder
before(
  async () => {
    t = await start()
    a = await t.business('alpha')
    folder = path.join(t.data, 'backups')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const script = (name, args, env = {}) =>
  execFileSync('sh', [path.join(ROOT, 'scripts', name), ...args], {
    env: {
      ...process.env,
      ...(existsSync(HOMEBREW) && { PG_BIN: HOMEBREW }),
      DATABASE_URL: t.databaseUrl,
      REDIS_URL: t.redis.url,
      BACKUP_DIR: folder,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString()
const newest = (prefix) => path.join(folder, readdirSync(folder).filter((f) => f.startsWith(prefix)).sort().at(-1))
const count = async (table) => (await t.one(`select count(*)::int as n from ${table}`)).n

describe('backup and restore', { timeout: 300_000 }, () => {
  test('a database backup restores with the same records', async () => {
    const browser = t.call(a, { hold: 3 })
    const { callId } = await browser.started
    await browser.left
    await t.finished(callId)
    script('backup.sh', ['db'])
    const file = newest('db-')
    assert.equal(statSync(file).mode & 0o077, 0, 'others on the machine can read the backup')
    const report = script('restore.sh', ['check', file])
    for (const table of ['calls', 'workspaces', 'usage_events', 'call_events'])
      assert.match(report, new RegExp(`^${table} ${await count(table)}$`, 'm'))
    const left = await t.rows(`select datname from pg_database where datname like 'vaani_restore_%'`)
    assert.deepEqual(left, [])
  })

  test('copies older than the set number of days are removed', async () => {
    const old = path.join(folder, 'db-20000101T000000Z.dump')
    writeFileSync(old, 'old')
    utimesSync(old, new Date('2000-01-01'), new Date('2000-01-01'))
    script('backup.sh', ['db'], { BACKUP_KEEP_DAYS: '7' })
    assert.equal(existsSync(old), false)
  })

  test('after losing Redis, the backup lets another service close an unfinished call', async () => {
    await t.startVoice('b')
    const browser = t.call(a, { hold: 14, mode: 'vanish' })
    const { callId } = await browser.started
    assert.equal(await browser.audio, true)
    await new Promise((resolve) => setTimeout(resolve, 7000))
    const running = (await t.voice('/health/ready', 'a')).json.activeCalls ? 'a' : 'b'
    script('backup.sh', ['redis'])
    // The service running the call and everything in Redis are lost together.
    await t.stopVoice('SIGKILL', running)
    await t.redis.stop()
    rmSync(t.redis.dir, { recursive: true, force: true })
    script('restore.sh', ['redis', newest('redis-'), t.redis.dir])
    await t.redis.start()
    const call = await t.waitFor(
      async () => (await t.rows(`select * from calls where id = $1 and state_reason = 'voice worker lost'`, [callId])).at(0),
      'the unfinished call to be closed',
      45_000,
    )
    assert.ok(call.duration_sec >= 4, `seconds kept: ${call.duration_sec}`)
    await t.startVoice(running)
  })

  test('restoring never overwrites Redis data that is there', () => {
    assert.throws(() => script('restore.sh', ['redis', newest('redis-'), t.redis.dir]), /already has data/)
  })

  test('a full database restore needs to be confirmed', () => {
    assert.throws(() => script('restore.sh', ['db', newest('db-')]), /--yes/)
  })
})
