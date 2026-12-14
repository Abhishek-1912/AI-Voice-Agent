// The monitor: quiet when all is well, and one alert when something breaks and one when it is well again.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { FRONTEND, start } from './harness.mjs'

let t, who, hook, monitor, backups
const alerts = []
const emails = []
let output = ''

const pause = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000))
const heard = (pattern, after = 0) => t.waitFor(async () => alerts.slice(after).find((a) => pattern.test(a)), `the alert ${pattern}`, 40_000)

before(
  async () => {
    t = await start({ s3: true, JOBS: 'off' })
    who = await t.business('zzyzx')
    backups = path.join(t.data, 'backups')
    mkdirSync(backups)
    writeFileSync(path.join(backups, 'db-now.dump'), 'x')
    hook = createServer((request, response) => {
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => {
        ;(request.url === '/emails' ? emails : alerts).push(JSON.parse(body).text)
        response.end('{}')
      })
    })
    await new Promise((resolve) => hook.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${hook.address().port}`
    monitor = spawn('node', ['scripts/monitor.mjs'], {
      cwd: FRONTEND,
      env: {
        ...process.env,
        APP_URL: 'http://localhost:3100',
        VOICE_URL: 'http://127.0.0.1:8799',
        VOICE_SERVICE_SECRET: t.secret,
        BACKUP_DIR: backups,
        MONITOR_SECONDS: '1',
        ALERT_WEBHOOK_URL: `${url}/hook`,
        ALERT_EMAIL: 'ops@example.test',
        RESEND_API_KEY: 'test-only',
        RESEND_URL: `${url}/emails`,
      },
    })
    for (const stream of [monitor.stdout, monitor.stderr]) stream.on('data', (chunk) => (output += chunk))
  },
  { timeout: 120_000 },
)
after(async () => {
  monitor?.kill()
  hook?.close()
  await t.stop()
})

describe('monitoring and alerts', { timeout: 300_000 }, () => {
  test('a test message can be sent to check that alerts arrive', async () => {
    const run = spawn('node', ['scripts/monitor.mjs', '--test'], {
      cwd: FRONTEND,
      env: { ...process.env, ALERT_WEBHOOK_URL: `http://127.0.0.1:${hook.address().port}/hook`, ALERT_EMAIL: '', VOICE_SERVICE_SECRET: t.secret },
    })
    assert.equal(await new Promise((resolve) => run.once('exit', resolve)), 0)
    assert.match(alerts.pop(), /UpliftCalls TEST/)
  })

  test('nothing is sent while everything is well', async () => {
    await pause(5)
    assert.deepEqual(alerts, [])
  })

  test('a voice service that stops is reported once, and again when it is back', async () => {
    await t.stopVoice()
    await heard(/PROBLEM.*voice service does not answer/)
    await pause(4)
    assert.equal(alerts.filter((a) => /voice service does not answer/.test(a)).length, 1)
    const seen = alerts.length
    await t.startVoice()
    await heard(/SOLVED.*voice service does not answer/, seen)
    assert.ok(emails.some((e) => /voice service does not answer/.test(e)))
  })

  test('Redis, storage and fewer voice services than expected', async () => {
    await t.redis.stop()
    await heard(/PROBLEM.*Redis/)
    await t.redis.start()
    await heard(/SOLVED.*Redis/)
    await t.storage.stop()
    await heard(/PROBLEM.*recording storage/)
  })

  test('failed calls, jobs that failed or are stuck, and an old backup', async () => {
    const browser = t.call(who, { hold: 3 })
    const { callId } = await browser.started
    await browser.left
    await t.waitFor(async () => t.one(`select 1 from calls where id = $1 and state = 'COMPLETED'`, [callId]), 'the call to end')
    await t.rows(`update jobs set run_after = now() - interval '1 hour' where call_id = $1`, [callId])
    await heard(/PROBLEM.*waiting/)
    await t.rows(`update jobs set status = 'failed' where call_id = $1`, [callId])
    await heard(/PROBLEM.*jobs have failed/)
    const long_ago = new Date(Date.now() - 3 * 24 * 3600 * 1000)
    utimesSync(path.join(backups, 'db-now.dump'), long_ago, long_ago)
    await heard(/PROBLEM.*backup/)
    const before = alerts.length
    const vanished = t.call(who, { mode: 'silent' })
    await vanished.started
    await heard(/calls failed/, before)
    assert.doesNotMatch([...alerts, ...emails, output].join('\n'), /zzyzx|five pm|test-only|Biz /i)
  })

  test('the website being down is reported', async () => {
    const seen = alerts.length
    await t.stopApp()
    await heard(/PROBLEM.*website/, seen)
    await t.startApp()
  })
})
