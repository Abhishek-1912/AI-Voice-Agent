// Backups of the database and Redis, and proof that they can be put back.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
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
const newestIn = (where, prefix) => path.join(where, readdirSync(where).filter((f) => f.startsWith(prefix)).sort().at(-1))
const newest = (prefix) => newestIn(folder, prefix)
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

  test('no password appears in any command the scripts run', () => {
    // Stand-ins for the database and Redis tools that write down how they were called.
    const tools = path.join(t.data, 'stand-ins')
    const log = path.join(tools, 'calls.log')
    mkdirSync(tools, { recursive: true })
    for (const name of ['pg_dump', 'pg_restore', 'psql', 'redis-cli']) {
      writeFileSync(
        path.join(tools, name),
        `#!/bin/sh
echo "${name} $* | PGPASSWORD=\${PGPASSWORD:-} REDISCLI_AUTH=\${REDISCLI_AUTH:-}" >> '${log}'
for a in "$@"; do case $a in --file=*) : > "\${a#--file=}";; esac; done
if [ "\${prev:-}" = --rdb ]; then :; fi
while [ $# -gt 0 ]; do [ "$1" = --rdb ] && : > "$2"; shift; done
`,
      )
      chmodSync(path.join(tools, name), 0o755)
    }
    const env = {
      PG_BIN: tools,
      DATABASE_URL: 'postgresql://keeper:p%40ss%25w:rd@db.example:5432/vaani?sslmode=require',
      REDIS_URL: 'redis://:r3dis%23pass@cache.example:6379/0',
      BACKUP_DIR: path.join(tools, 'out'),
    }
    script('backup.sh', ['all'], env)
    script('restore.sh', ['check', newestIn(env.BACKUP_DIR, 'db-')], env)
    const ran = readFileSync(log, 'utf8').trim().split('\n')
    const [commands, secrets] = [ran.map((l) => l.split(' | ')[0]).join('\n'), ran.map((l) => l.split(' | ')[1])]
    for (const secret of ['p%40ss', 'p@ss', 'r3dis']) assert.equal(commands.includes(secret), false, secret)
    assert.match(commands, /pg_dump .*postgresql:\/\/keeper@db\.example:5432\/vaani\?sslmode=require/)
    assert.match(commands, /psql .*postgresql:\/\/keeper@db\.example:5432\/vaani_restore_/)
    assert.match(commands, /redis-cli -u redis:\/\/cache\.example:6379\/0 --rdb/)
    assert.ok(secrets.some((l) => l.includes('PGPASSWORD=p@ss%w:rd ')), 'the database password reaches the tool')
    assert.ok(secrets.some((l) => l.includes('REDISCLI_AUTH=r3dis#pass')), 'the Redis password reaches the tool')

    assert.throws(() => script('backup.sh', ['db'], { ...env, DATABASE_URL: '', DATABASE_URL_FILE: path.join(tools, 'nothing-here') }))

    // Docker gives the address in a file, so that it is not in the container's settings either.
    const address = path.join(tools, 'redis_url')
    writeFileSync(address, 'redis://:fromfile@cache.example:6379/0\n')
    rmSync(log)
    script('backup.sh', ['redis'], { ...env, REDIS_URL: '', REDIS_URL_FILE: address })
    assert.match(readFileSync(log, 'utf8'), /redis-cli -u redis:\/\/cache\.example:6379\/0 --rdb .*REDISCLI_AUTH=fromfile/)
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
