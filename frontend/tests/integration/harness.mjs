// Starts the real website and the real voice service (with fake speech providers) on a temporary database.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createSocket } from 'node:dgram'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { configFromCaller } from '../../lib/agents/config.ts'
import * as agents from '../../lib/agents/lifecycle.ts'
import { testDatabaseServer } from './local-database.mjs'

export const FRONTEND = path.resolve(import.meta.dirname, '../..')
const BACKEND = path.resolve(FRONTEND, '../backend')
const PYTHON = path.join(BACKEND, '.venv/bin/python')
export const APP = 'http://localhost:3100'
const VOICE = 'http://127.0.0.1:8799'
export const SECRET = randomBytes(24).toString('hex')

const devUrl = () => {
  const file = path.join(FRONTEND, '.env.local')
  return testDatabaseServer(process.env, existsSync(file) ? readFileSync(file, 'utf8') : '')
}

const databaseUrl = (name) => Object.assign(new URL(devUrl()), { pathname: `/${name}` }).toString()

export async function createDatabase() {
  const name = `vaani_test_${randomBytes(4).toString('hex')}`
  const admin = new pg.Client({ connectionString: devUrl() })
  await admin.connect()
  await admin.query(`create database ${name}`)
  const url = databaseUrl(name)
  return {
    url,
    async drop() {
      await admin.query(`drop database ${name} with (force)`)
      await admin.end()
    },
  }
}

export function setupDatabase(url) {
  return execFileSync('node', ['db/migrate.mjs', 'up'], { cwd: FRONTEND, env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' }).toString()
}

async function waitFor(check, what, ms = 30_000) {
  const end = Date.now() + ms
  for (;;) {
    // A check that never answers must not stop the time limit from being noticed.
    let timer
    const tooLong = new Promise((resolve) => (timer = setTimeout(resolve, Math.max(end - Date.now(), 1000), false)))
    const result = await Promise.race([check().catch(() => false), tooLong])
    clearTimeout(timer)
    if (result) return result
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

/** A real Redis of our own, which a test can stop and start again. Its data survives a restart. */
async function redisServer(dir) {
  mkdirSync(dir, { recursive: true })
  const port = await freePort()
  let child
  const run = async () => {
    child = spawn('redis-server', ['--port', String(port), '--bind', '127.0.0.1', '--dir', dir, '--appendonly', 'yes', '--save', ''], { stdio: 'ignore' })
    await waitFor(async () => execFileSync('redis-cli', ['-p', String(port), 'ping']).toString().startsWith('PONG'), 'Redis')
  }
  const stop = () => ended(child)
  await run()
  return { url: `redis://127.0.0.1:${port}/0`, dir, stop, start: run }
}

/** What docker-compose.linux.yml lets the relay do and reach, with this machine as the server. */
const relayLimits = () =>
  [...readFileSync(path.join(BACKEND, '../docker-compose.linux.yml'), 'utf8').matchAll(/^\s+- (--(?:no-tcp-relay|user-quota|total-quota|max-bps|bps-capacity|denied-peer-ip|allowed-peer-ip)\S*)$/gm)].map(
    (found) => found[1].replace('${PUBLIC_IP:-}', '127.0.0.1'),
  )

/** A real TURN server (coturn) on this machine. */
async function turnServer(log, secret) {
  const port = await freePort()
  let said = ''
  const child = spawn(
    'turnserver',
    ['-n', '--listening-ip', '127.0.0.1', '--relay-ip', '127.0.0.1', '--listening-port', String(port), '--use-auth-secret', `--static-auth-secret=${secret}`,
      '--realm', 'vaani',
      // Older coturn (GitHub's) will not allow loopback peers without a password on its admin console.
      '--allow-loopback-peers', `--cli-password=${randomUUID()}`, '--no-tls', '--no-multicast-peers', '--log-file', 'stdout', '--simple-log', ...relayLimits()],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (said = (said + chunk).slice(-4000)))
  try {
    await waitFor(() => answersStun(port), 'the TURN server', 20_000)
  } catch (error) {
    throw new Error(`${error.message}. It ${child.exitCode === null ? 'is still running' : `left with code ${child.exitCode}`} and said:\n${said}`)
  }
  return {
    url: `turn:127.0.0.1:${port}?transport=udp`,
    stop: () => ended(child),
  }
}

/** Waiting for a program that has already left would wait for ever. */
const ended = async (child) => {
  if (!child || child.exitCode !== null || child.signalCode) return
  child.kill('SIGTERM')
  await new Promise((resolve) => child.once('exit', resolve))
}

/** Sends a STUN binding request and resolves when something answers. */
const answersStun = (port) =>
  new Promise((resolve) => {
    const socket = createSocket('udp4')
    const done = (answered) => {
      clearTimeout(timer)
      socket.close()
      resolve(answered)
    }
    const timer = setTimeout(done, 300, false)
    socket.once('message', () => done(true))
    socket.once('error', () => done(false))
    socket.send(Buffer.concat([Buffer.from('000100002112a442', 'hex'), randomBytes(12)]), port, '127.0.0.1')
  })

/** A stand-in for S3. It does not check signatures, so it cannot show that a bucket is private. */
async function s3Server(log) {
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const child = spawn(PYTHON, ['-m', 'moto.server', '-H', '127.0.0.1', '-p', String(port)], { cwd: BACKEND, stdio: ['ignore', log, log] })
  await waitFor(async () => (await fetch(url)).status < 500, 'the storage stand-in')
  const bucket = `${url}/vaani-test`
  const ask = async (address, options) => {
    const response = await fetch(address, { ...options, signal: AbortSignal.timeout(15_000) })
    return { ok: response.ok, text: await response.text() } // an unread answer can upset Node when the server closes
  }
  const createBucket = async () => assert.ok((await ask(bucket, { method: 'PUT' })).ok)
  await createBucket()
  return {
    url,
    createBucket,
    env: { S3_BUCKET: 'vaani-test', S3_ENDPOINT: url, S3_REGION: 'us-east-1', S3_ACCESS_KEY_ID: 'test', S3_SECRET_ACCESS_KEY: 'test-only' },
    keys: async () => [...(await ask(`${bucket}?list-type=2`)).text.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]),
    /** Uploads fail while the bucket is away. */
    removeBucket: async () => {
      // Deleting needs a signed request, so ask the same library the service uses.
      execFileSync(PYTHON, ['-c', `import boto3
b = boto3.resource('s3', endpoint_url='${url}', region_name='us-east-1', aws_access_key_id='test', aws_secret_access_key='test-only').Bucket('vaani-test')
b.objects.all().delete()
b.delete()`], { timeout: 30_000 })
    },
    stop: () => ended(child),
  }
}

export async function start(settings = {}) {
  const database = await createDatabase()
  setupDatabase(database.url)
  const db = new pg.Client({ connectionString: database.url })
  await db.connect()
  const pool = new pg.Pool({ connectionString: database.url })
  pool.on('error', () => {})
  const data = mkdtempSync(path.join(tmpdir(), 'vaani-test-'))
  const log = openSync(path.join(data, 'servers.log'), 'a')
  const redis = await redisServer(path.join(data, 'redis'))
  const { voiceEnv = {}, s3 = false, turn, real = false, ...appSettings } = settings
  // real: the actual voice service with the speech provider in backend/.env, for load tests.
  // turn: the secret the relay expects. The voice service is told `turn.secret`.
  const relay = turn ? await turnServer(log, turn.serverSecret ?? turn.secret) : null
  if (relay) Object.assign(voiceEnv, { TURN_URLS: relay.url, TURN_SECRET: turn.secret })
  const storage = s3 ? await s3Server(log) : null
  Object.assign(voiceEnv, storage?.env)
  const env = {
    ...process.env,
    DATABASE_URL: database.url,
    // .env.local may name a hosted database's certificate. The local test server has no use for it.
    DATABASE_CA_FILE: '',
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    BETTER_AUTH_URL: APP,
    VOICE_SERVICE_URL: VOICE,
    VOICE_SERVICE_SECRET: SECRET,
    MAIL_OUTBOX: path.join(data, 'mail'),
    RESEND_API_KEY: '',
    OWNER_USER_ID: 'nobody',
    // Calls are free in most tests, so they do not run out of wallet money. wallet.test.mjs sets a price.
    CALL_PRICE_PAISE: '0',
    // Most test businesses have never paid. trial.test.mjs sets the real free-trial limits.
    TRIAL_MAX_CONCURRENT: '100',
    TRIAL_TOTAL_MAX_CONCURRENT: '100',
    TRIAL_TOTAL_DAILY_MINUTES: '100000',
    JOB_POLL_MS: '200',
    JOB_RETRY_SECONDS: '0.3',
    JOB_MAX_ATTEMPTS: '3',
    ...appSettings,
  }
  let app
  const voices = {}
  const ports = { a: 8799, b: 8798 }
  // The first voice service keeps its files in the test folder, the others in a folder inside it.
  const folder = (name) => (name === 'a' ? data : path.join(data, name))

  const launchApp = async () => {
    app = spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', '3100'], { cwd: FRONTEND, env, stdio: ['ignore', log, log] })
    await waitFor(async () => (await fetch(`${APP}/login`)).ok, 'the website')
  }
  const launchVoice = async (name = 'a', extra = {}) => {
    mkdirSync(folder(name), { recursive: true })
    voices[name] = spawn(PYTHON, [real ? 'live.py' : 'tests/fake_voice.py'], {
      cwd: BACKEND,
      stdio: ['ignore', log, log],
      env: {
        ...process.env,
        VOICE_PORT: String(ports[name]),
        APP_URL: 'http://127.0.0.1:3100',
        VOICE_SERVICE_SECRET: SECRET,
        ...(!real && { SARVAM_API_KEY: 'test-only', CONNECT_SECONDS: '4' }),
        VOICE_DATA: folder(name),
        REDIS_URL: redis.url,
        WORKER_ID: name,
        ALLOW_LOCAL_RECORDINGS: '1', // several services on one test machine, without storage
        RETRY_SECONDS: '1',
        BEAT_SECONDS: '0.3',
        WORKER_SECONDS: '2',
        LEASE_SECONDS: '4',
        ...voiceEnv,
        ...extra,
      },
    })
    await waitFor(async () => (await fetch(`http://127.0.0.1:${ports[name]}/health/ready`)).ok, `voice service ${name}`)
  }
  const kill = async (child, signal = 'SIGTERM') => {
    if (!child || child.exitCode !== null || child.signalCode) return
    child.kill(signal)
    await new Promise((resolve) => child.once('exit', resolve))
  }

  for (const port of [APP, VOICE, 'http://127.0.0.1:8798']) {
    if (await fetch(port).catch(() => null)) throw new Error(`Something already listens on ${port}`)
  }
  await launchApp()
  await launchVoice()

  const lines = (file) => (existsSync(path.join(data, file)) ? readFileSync(path.join(data, file), 'utf8').split('\n').filter(Boolean) : [])
  const mail = () =>
    existsSync(path.join(data, 'mail'))
      ? readdirSync(path.join(data, 'mail')).sort().map((f) => JSON.parse(readFileSync(path.join(data, 'mail', f), 'utf8')))
      : []

  const rows = async (query, values) => (await db.query(query, values)).rows
  const one = async (query, values) => (await rows(query, values))[0]

  /** A request like a browser's. Each gets its own address unless told otherwise, so rate limits do not interfere. */
  async function request(url, { method = 'GET', body, cookie, headers = {}, ip } = {}) {
    const address = ip ?? `10.${randomBytes(3).join('.')}`
    const response = await fetch(url.startsWith('http') ? url : APP + url, {
      method,
      redirect: 'manual',
      headers: {
        Origin: APP,
        'X-Forwarded-For': address,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(cookie && { Cookie: cookie }),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    })
    const text = await response.text()
    let json
    try {
      json = JSON.parse(text)
    } catch {}
    const cookies = response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    return { status: response.status, json, text, cookies, location: response.headers.get('location') }
  }

  const linkIn = (message) => message.text.match(/https?:\/\/\S+/)[0]
  const mailFor = (email, subject) =>
    waitFor(async () => mail().filter((m) => m.to === email && m.subject.startsWith(subject)).at(-1), `mail to ${email}`, 5000)

  /** A signed-up, verified business with one AI caller. */
  async function business(tag) {
    const email = `${tag}-${randomBytes(3).toString('hex')}@example.test`
    const password = randomBytes(12).toString('hex')
    await request('/api/auth/sign-up/email', {
      method: 'POST',
      body: { email, password, name: tag, businessName: `Biz ${tag}`, callbackURL: '/app' },
    })
    const verified = await request(linkIn(await mailFor(email, 'Confirm')))
    const cookie = verified.cookies
    await request('/app', { cookie })
    const { id, userId } = await one('select m.workspace_id as id, u.id as "userId" from memberships m join "user" u on u.id = m.user_id where u.email = $1', [email])
    const owner = { workspaceId: id, userId, role: 'owner' }
    const caller = await agents.createAgent(
      pool,
      owner,
      configFromCaller({ name: `${tag} caller`, language: 'English', greeting: 'We keep your medical records safe.', instructions: 'Be polite', collect: 'Name' }),
    )
    const live = await agents.publish(pool, owner, caller.id, 1, '')
    assert.equal(live.ok, true, live.error)
    return { email, password, cookie, id, userId, callerId: caller.id }
  }

  /** A verified person with no business yet. */
  async function person(tag) {
    const email = `${tag}-${randomBytes(3).toString('hex')}@example.test`
    const password = randomBytes(12).toString('hex')
    await request('/api/auth/sign-up/email', { method: 'POST', body: { email, password, name: tag, businessName: 'My business', callbackURL: '/app' } })
    const { cookies } = await request(linkIn(await mailFor(email, 'Confirm')))
    const { id: userId } = await one('select id from "user" where email = $1', [email])
    return { email, password, cookie: cookies, userId }
  }

  const unescape = (text) => text.replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
  const attribute = (tag, name) => {
    const found = tag.match(new RegExp(` ${name}="([^"]*)"`))
    return found ? unescape(found[1]) : undefined
  }

  /** The forms on a page, as a browser without JavaScript would see them. */
  async function forms(page, who) {
    const { text, status } = await request(page, { cookie: who.cookie })
    assert.equal(status, 200, `${page} answered ${status}`)
    return [...text.matchAll(/<form\b[\s\S]*?<\/form>/g)].map(([html]) => {
      const fields = []
      for (const [tag] of html.matchAll(/<input\b[^>]*>/g)) {
        const name = attribute(tag, 'name')
        if (name && !['file', 'submit'].includes(attribute(tag, 'type')) && !(attribute(tag, 'type') === 'checkbox' && !tag.includes(' checked'))) fields.push([name, attribute(tag, 'value') ?? ''])
      }
      for (const [, open, options] of html.matchAll(/(<select\b[^>]*>)([\s\S]*?)<\/select>/g)) {
        const chosen = options.match(/<option\b[^>]*selected[^>]*>/) ?? options.match(/<option\b[^>]*>/)
        fields.push([attribute(open, 'name'), attribute(chosen[0], 'value') ?? ''])
      }
      for (const [, open, body] of html.matchAll(/(<textarea\b[^>]*>)([\s\S]*?)<\/textarea>/g)) fields.push([attribute(open, 'name'), unescape(body)])
      return { html, page, fields }
    })
  }

  /** Sends a form, possibly as someone who was never shown it. */
  async function submit(form, who, changes = {}) {
    const data = new FormData()
    const values = new Map(form.fields)
    for (const [name, value] of Object.entries(changes))
      if (value === null) values.delete(name) // a box that was unticked
      else values.set(name, value)
    for (const [name, value] of values) data.append(name, value)
    const response = await fetch(APP + form.page, {
      method: 'POST',
      redirect: 'manual',
      headers: { Origin: APP, Cookie: who.cookie, 'X-Forwarded-For': `10.${randomBytes(3).join('.')}` },
      body: data,
    })
    const text = await response.text()
    return { status: response.status, text, cookies: response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), location: response.headers.get('location') }
  }

  /** Runs the scripted browser. Resolves when it has left. */
  function call(who, { mode = 'close', hold = 4, leadId, relay = false, speak, use } = {}) {
    const child = spawn(
      PYTHON,
      ['tests/fake_browser.py', JSON.stringify({ base: APP, cookie: who.cookie, mode, hold, relay, speak, body: { callerId: who.callerId, leadId, use } })],
      { cwd: BACKEND, stdio: ['ignore', 'pipe', log] },
    )
    const output = []
    let buffered = ''
    let first, connected
    const started = new Promise((resolve) => (first = resolve))
    const audio = new Promise((resolve) => (connected = resolve))
    child.stdout.on('data', (chunk) => {
      buffered += chunk
      for (let end; (end = buffered.indexOf('\n')) >= 0; buffered = buffered.slice(end + 1)) {
        const line = JSON.parse(buffered.slice(0, end))
        output.push(line)
        if ('status' in line) first(line)
        if ('connected' in line) connected(line.connected)
      }
    })
    const left = new Promise((resolve) => child.once('exit', resolve))
    // A refused or broken call never connects: say so instead of waiting for ever.
    left.then(() => {
      first({})
      connected(false)
    })
    return { started, audio, left, output }
  }

  /** The saved call once the voice service has reported it and the summary is done. */
  const finished = (callId, ms = 60_000) =>
    waitFor(() => one(`select * from calls where id = $1 and processing = 'done'`, [callId]), `call ${callId} to finish`, ms)

  /** Reports a call event the way the voice service does. */
  const report = (event, secret = SECRET) =>
    request('/api/internal/voice-events', { method: 'POST', body: event, headers: { 'X-Voice-Secret': secret } })

  /** A call that exists in the database only, for tests that need exact values. */
  async function savedCall(who, values = {}) {
    const row = { state: 'ACTIVE', contact: 'Ravi', phone: '—', started: new Date(), ...values }
    return one(
      `insert into calls (workspace_id, session_id, state, ai_caller_id, contact, phone, direction, agent, status, outcome, started_at, max_seconds)
       values ($1, $2, $3, $4, $5, $6, 'Inbound', 'Test', 'Live', 'Test call', $7, 600) returning *`,
      [who.id, randomUUID(), row.state, who.callerId, row.contact, row.phone, row.started],
    )
  }

  const endedEvent = (who, row, changes = {}) => ({
    type: 'ended',
    sessionId: row.session_id,
    workspaceId: who.id,
    callId: row.id,
    state: 'COMPLETED',
    reason: '',
    startedAt: new Date().toISOString(),
    seconds: 30,
    lines: [{ speaker: 'Caller', text: 'Ravi here, five pm please', t: '0:05' }],
    slot: null,
    ...changes,
  })

  return {
    db,
    data,
    databaseUrl: database.url,
    secret: SECRET,
    pids: () => ({ website: app.pid, voice: voices.a.pid }),
    rows,
    one,
    request,
    business,
    person,
    forms,
    submit,
    call,
    finished,
    report,
    savedCall,
    endedEvent,
    waitFor,
    mail,
    mailFor,
    linkIn,
    spoken: () => lines('spoken.log'),
    prompts: () => lines('prompts.log'),
    asked: () => lines('collect.log'),
    voices: () => lines('voice.log'),
    pool,
    /** Changes settings of an AI caller and publishes them, as its business's owner. */
    async publish(who, patch, id = who.callerId) {
      const owner = { workspaceId: who.id, userId: who.userId, role: 'owner' }
      const { revision } = await one('select draft_revision as revision from ai_callers where id = $1', [id])
      const saved = await agents.saveDraft(pool, owner, id, revision, patch)
      assert.equal(saved.ok, true, saved.error)
      return agents.publish(pool, owner, id, saved.revision, '')
    },
    summaries: () => lines('summaries.log').length,
    failSummaries: (on) => (on ? writeFileSync(path.join(data, 'summary-fails'), '') : rmSync(path.join(data, 'summary-fails'), { force: true })),
    recording: (sessionId) => path.join(data, 'recordings', `${sessionId}.wav`),
    redis,
    storage,
    folder,
    voice: (path, name = 'a') => request(`http://127.0.0.1:${ports[name]}${path}`, { headers: { 'X-Voice-Secret': SECRET } }),
    stopVoice: (signal, name = 'a') => kill(voices[name], signal),
    startVoice: launchVoice,
    stopApp: () => kill(app),
    startApp: launchApp,
    async stop() {
      await pool.end()
      for (const child of Object.values(voices)) await kill(child)
      await kill(app)
      await redis.stop()
      await storage?.stop()
      await relay?.stop()
      await db.end()
      await database.drop()
      if (process.env.KEEP_TEST_DATA) console.log('test data kept in', data)
      else rmSync(data, { recursive: true, force: true })
    },
  }
}
