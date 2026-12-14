// Looks at the website, the voice service, the job queue, storage and backups, and says when something is wrong.
//
//   node scripts/monitor.mjs          watches for ever, one look every MONITOR_SECONDS
//   node scripts/monitor.mjs --once   one look; exit code 1 if something is wrong
//   node scripts/monitor.mjs --test   sends a test message to every place set up; exit code 1 if one refuses
//
// Alerts go to ALERT_WEBHOOK_URL (Slack, Discord, Google Chat) and/or ALERT_EMAIL. HEARTBEAT_URL is opened after
// every look, so an outside service can notice when this server, or this program, stops altogether.
// Messages hold counts and fixed words only, never names, numbers or anything said on a call.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const env = (name) => process.env[name] || (process.env[`${name}_FILE`] ? readFileSync(process.env[`${name}_FILE`], 'utf8').trim() : '')
const number = (name, fallback) => Number(process.env[name]) || fallback

const APP = env('APP_URL') || 'http://127.0.0.1:3000'
const VOICE = env('VOICE_URL') || 'http://127.0.0.1:8766'
const SECRET = env('VOICE_SERVICE_SECRET')
const EVERY = number('MONITOR_SECONDS', 60)
const REPEAT_MS = number('ALERT_REPEAT_MINUTES', 60) * 60_000

const get = async (url) => {
  const response = await fetch(url, { headers: { 'X-Voice-Secret': SECRET }, signal: AbortSignal.timeout(15_000) })
  return { ok: response.ok, text: await response.text() }
}
const json = (answer) => {
  try {
    return JSON.parse(answer.text)
  } catch {
    return {}
  }
}
/** The value of one line of the metrics text, or the sum of every line that starts that way. */
const metric = (text, name) =>
  text.split('\n').filter((line) => line.startsWith(`${name} `) || line.startsWith(`${name}{`)).reduce((sum, line) => sum + Number(line.split(' ').at(-1)), 0)

let failedBefore = null

/** What is wrong now, and how many calls have failed since the last look. */
async function look() {
  const wrong = []
  let failed = 0

  const site = await get(`${APP}/api/health/ready`).catch(() => null)
  if (!site) wrong.push('the website does not answer')
  else if (json(site).database !== 'ok') wrong.push('the website cannot reach the database (PostgreSQL)')

  const voice = await get(`${VOICE}/health/ready`).catch(() => null)
  if (!voice) wrong.push('the voice service does not answer')
  else if (json(voice).redis === 'down') wrong.push('Redis is down: new calls are refused')
  else if (!voice.ok) wrong.push('the voice service is not ready')
  else {
    const body = json(voice)
    if (body.workers < number('EXPECTED_WORKERS', 1)) wrong.push(`only ${body.workers} voice services are running`)
    if (body.unreportedCalls > number('UNREPORTED_LIMIT', 3)) wrong.push('finished calls are not reaching the website')

    const stats = await get(`${VOICE}/live/metrics`).catch(() => null)
    if (stats?.ok) {
      if (/^vaani_storage_up 0$/m.test(stats.text)) wrong.push('the recording storage cannot be reached')
      const total = metric(stats.text, 'vaani_calls_total{state="FAILED"}')
      if (failedBefore !== null && total > failedBefore) failed = total - failedBefore
      failedBefore = total
    }
  }

  if (site) {
    const jobs = await get(`${APP}/api/internal/metrics`).catch(() => null)
    if (jobs?.ok) {
      const bad = metric(jobs.text, 'vaani_jobs{status="failed"}')
      if (bad) wrong.push('after-call jobs have failed (run jobs:retry after fixing the cause)')
      if (metric(jobs.text, 'vaani_jobs_oldest_waiting_seconds') > number('STUCK_SECONDS', 300)) wrong.push('after-call jobs are waiting and not being done')
    } else wrong.push('the job queue cannot be read')
  }

  if (env('BACKUP_DIR')) {
    let newest = 0
    try {
      for (const file of readdirSync(env('BACKUP_DIR')))
        if (/^db-.*\.dump$/.test(file)) newest = Math.max(newest, statSync(path.join(env('BACKUP_DIR'), file)).mtimeMs)
    } catch {
      // No folder is the same as no backup.
    }
    if (Date.now() - newest > number('BACKUP_MAX_HOURS', 26) * 3_600_000) wrong.push('there is no recent database backup')
  }
  return { wrong, failed }
}

async function post(url, body, headers = {}) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`answered ${response.status}`)
}

/** Sends to every place that is set up. A place that fails is logged and does not stop the others. */
async function alert(text) {
  console.log(JSON.stringify({ time: new Date().toISOString(), service: 'monitor', event: 'alert', message: text }))
  const webhook = env('ALERT_WEBHOOK_URL')
  const email = env('ALERT_EMAIL')
  const sends = []
  if (webhook) sends.push(post(webhook, { text, content: text }))
  if (email && env('RESEND_API_KEY'))
    sends.push(
      post(env('RESEND_URL') || 'https://api.resend.com/emails', { from: env('MAIL_FROM') || 'onboarding@resend.dev', to: [email], subject: text.slice(0, 120), text }, {
        Authorization: `Bearer ${env('RESEND_API_KEY')}`,
      }),
    )
  const refused = (await Promise.allSettled(sends)).filter((result) => result.status === 'rejected')
  for (const result of refused) console.error(JSON.stringify({ service: 'monitor', event: 'alert.not_sent', error: result.reason.message }))
  return { sent: sends.length - refused.length, refused: refused.length }
}

if (process.argv.includes('--test')) {
  const { sent, refused } = await alert('UpliftCalls TEST: alerts are set up. Nothing is wrong.')
  console.log(`sent to ${sent} place(s), refused by ${refused}`)
  process.exit(sent && !refused ? 0 : 1)
}

if (process.argv.includes('--once')) {
  const { wrong } = await look()
  console.log(wrong.length ? wrong.join('\n') : 'nothing is wrong')
  process.exit(wrong.length ? 1 : 0)
}

const seen = new Map() // problem -> looks in a row
const told = new Map() // problem -> when we last said so
let failedWaiting = 0
let failedToldAt = 0
console.log(JSON.stringify({ service: 'monitor', event: 'started', webhook: !!env('ALERT_WEBHOOK_URL'), email: !!env('ALERT_EMAIL'), heartbeat: !!env('HEARTBEAT_URL') }))

for (;;) {
  try {
    const { wrong, failed } = await look()
    // While the voice service or website is down we cannot tell whether what it reports is solved.
    const blind = wrong.some((w) => /does not answer|not ready|Redis is down/.test(w))
    for (const problem of wrong) seen.set(problem, (seen.get(problem) ?? 0) + 1)
    for (const problem of [...seen.keys()]) {
      if (wrong.includes(problem)) {
        // Two looks in a row, so a single slow answer wakes nobody.
        if (seen.get(problem) >= 2 && Date.now() - (told.get(problem) ?? 0) >= REPEAT_MS) {
          told.set(problem, Date.now())
          await alert(`UpliftCalls PROBLEM: ${problem}`)
        }
      } else if (!blind || /does not answer|not ready|Redis is down/.test(problem)) {
        if (told.has(problem)) await alert(`UpliftCalls SOLVED: ${problem}`)
        told.delete(problem)
        seen.delete(problem)
      }
    }
    failedWaiting += failed
    if (failedWaiting && Date.now() - failedToldAt >= 300_000) {
      await alert(`UpliftCalls PROBLEM: ${failedWaiting} calls failed since the last message`)
      failedWaiting = 0
      failedToldAt = Date.now()
    }
    if (env('HEARTBEAT_URL')) await fetch(env('HEARTBEAT_URL'), { signal: AbortSignal.timeout(10_000) }).catch(() => {})
  } catch (error) {
    console.error(JSON.stringify({ service: 'monitor', event: 'look.failed', error: error.message }))
  }
  await new Promise((resolve) => setTimeout(resolve, EVERY * 1000))
}
