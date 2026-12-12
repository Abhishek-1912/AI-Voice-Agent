// Load test: many speaking callers at once against the real voice service and speech provider.
// Uses its own temporary database, Redis and ports, and removes them afterwards. It costs provider credit.
//
//   pnpm build && node tests/load/load.mjs CLIP.wav 5,10,20
//
// CLIP.wav is one spoken sentence, 48 kHz mono. The callers run on this computer too and use part of it.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { start } from '../integration/harness.mjs'

const clip = path.resolve(process.argv[2])
const levels = (process.argv[3] ?? '5').split(',').map(Number)
const most = Math.max(...levels)

const t = await start({
  real: true,
  ORG_MAX_CONCURRENT: String(most),
  ORG_MAX_CONNECTING: String(most),
  TOTAL_MAX_CONCURRENT: String(most),
  // Each running call sets aside its longest possible length from the day's minutes, so allow plenty.
  ORG_DAILY_MINUTES: '1000',
  TOTAL_DAILY_MINUTES: '2000',
  voiceEnv: { TOTAL_MAX_CONCURRENT: String(most), ORG_CALL_STARTS_PER_MINUTE: '1000', BEAT_SECONDS: '3', WORKER_SECONDS: '15', LEASE_SECONDS: '20' },
})

const processes = () =>
  execFileSync('ps', ['-Ao', 'pid=,pcpu=,rss=,command=']).toString().split('\n').map((line) => {
    const [, pid, cpu, rss, command] = line.match(/^\s*(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/) ?? []
    return { pid: Number(pid), cpu: Number(cpu), mb: Number(rss) / 1024, command: command ?? '' }
  })

function watch() {
  const samples = []
  const { voice, website } = t.pids()
  const timer = setInterval(() => {
    const all = processes()
    const of = (match) => all.filter(match).reduce((sum, p) => ({ cpu: sum.cpu + p.cpu, mb: sum.mb + p.mb }), { cpu: 0, mb: 0 })
    samples.push({
      voice: of((p) => p.pid === voice),
      website: of((p) => p.pid === website),
      database: of((p) => /postgres/.test(p.command)),
      redis: of((p) => /redis-server/.test(p.command)),
      callers: of((p) => /fake_browser/.test(p.command)),
    })
  }, 1000)
  return () => {
    clearInterval(timer)
    const summary = {}
    for (const name of Object.keys(samples[0] ?? {})) {
      const cpu = samples.map((s) => s[name].cpu)
      summary[name] = {
        cpuAverage: Math.round(cpu.reduce((a, b) => a + b, 0) / cpu.length),
        cpuPeak: Math.round(Math.max(...cpu)),
        memoryPeakMB: Math.round(Math.max(...samples.map((s) => s[name].mb))),
      }
    }
    return summary
  }
}

const spread = (values) => {
  const sorted = values.filter((v) => v != null).sort((a, b) => a - b)
  if (!sorted.length) return null
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
  return { count: sorted.length, median: at(0.5), p95: at(0.95), max: sorted.at(-1) }
}

async function round(name, askers) {
  const stop = watch()
  const started = Date.now()
  const results = await Promise.all(
    askers.map(async ({ who }) => {
      const browser = t.call(who, { speak: clip, hold: 6 })
      const connected = await browser.audio
      await browser.left
      const found = (key) => browser.output.find((line) => key in line)?.[key]
      const answer = browser.output.find((line) => 'status' in line)
      return { who, connected, status: answer?.status, callId: answer?.callId, opening: found('openingHeard'), reply: found('replySeconds') }
    }),
  )
  const resources = stop()
  const accepted = results.filter((r) => r.status === 200)
  await t.waitFor(
    async () => (await t.rows(`select 1 from calls where id = any($1) and state not in ('COMPLETED','FAILED','CANCELLED')`, [accepted.map((r) => r.callId)])).length === 0,
    'the calls to end',
    90_000,
  )
  const rows = await t.rows('select id, state, state_reason, metrics from calls where id = any($1)', [accepted.map((r) => r.callId)])
  const step = (which) => spread(rows.map((r) => r.metrics?.[which]?.average))
  const byBusiness = {}
  for (const r of results) {
    const entry = (byBusiness[r.who.id] ??= { asked: 0, accepted: 0, answered: 0 })
    entry.asked++
    if (r.status === 200) entry.accepted++
    if (r.reply != null) entry.answered++
  }
  const report = {
    round: name,
    seconds: Math.round((Date.now() - started) / 1000),
    asked: results.length,
    accepted: accepted.length,
    refused: results.filter((r) => r.status === 429).length,
    connected: accepted.filter((r) => r.connected === true).length,
    heardOpening: accepted.filter((r) => r.opening).length,
    gotReply: accepted.filter((r) => r.reply != null).length,
    failed: rows.filter((r) => r.state === 'FAILED').map((r) => r.state_reason),
    replyHeardSeconds: spread(accepted.map((r) => r.reply)),
    speechToTextSeconds: step('stt'),
    modelSeconds: step('llm'),
    voiceSeconds: step('tts'),
    resources,
    byBusiness: Object.values(byBusiness),
  }
  console.log(`RESULT ${JSON.stringify(report)}`)
  return report
}

// Fresh businesses for each round, so the time the callers ask for is still free.
let made = 0
const two = async () => [await t.business(`first${++made}`), await t.business(`second${++made}`)]

try {
  for (const level of levels) {
    const businesses = await two()
    await round(`${level} at once`, Array.from({ length: level }, (_, i) => ({ who: businesses[i % 2] })))
  }
  if (process.env.COMPETE) {
    const [a, b] = await two()
    await t.rows('update workspaces set max_concurrent = $1 where id = any($2)', [5, [a.id, b.id]])
    await round('one business asks for far more than its share', [...Array(8).fill({ who: a }), ...Array(3).fill({ who: b })])
  }
} finally {
  await t.stop()
}
