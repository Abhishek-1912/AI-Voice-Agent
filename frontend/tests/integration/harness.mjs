// Starts the real website and the real voice service (with fake speech providers) on a temporary database.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'

export const FRONTEND = path.resolve(import.meta.dirname, '../..')
const BACKEND = path.resolve(FRONTEND, '../backend')
const PYTHON = path.join(BACKEND, '.venv/bin/python')
export const APP = 'http://localhost:3100'
const VOICE = 'http://127.0.0.1:8799'
export const SECRET = randomBytes(24).toString('hex')

const devUrl = () =>
  process.env.TEST_DATABASE_SERVER ??
  readFileSync(path.join(FRONTEND, '.env.local'), 'utf8').match(/^DATABASE_URL=["']?([^"'\n]+)/m)[1]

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
    const result = await check().catch(() => false)
    if (result) return result
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

export async function start(settings = {}) {
  const database = await createDatabase()
  setupDatabase(database.url)
  const db = new pg.Client({ connectionString: database.url })
  await db.connect()
  const data = mkdtempSync(path.join(tmpdir(), 'vaani-test-'))
  const log = openSync(path.join(data, 'servers.log'), 'a')
  const env = {
    ...process.env,
    DATABASE_URL: database.url,
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    BETTER_AUTH_URL: APP,
    VOICE_SERVICE_URL: VOICE,
    VOICE_SERVICE_SECRET: SECRET,
    MAIL_OUTBOX: path.join(data, 'mail'),
    RESEND_API_KEY: '',
    OWNER_USER_ID: 'nobody',
    ...settings,
  }
  let app, voice

  const launchApp = async () => {
    app = spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', '3100'], { cwd: FRONTEND, env, stdio: ['ignore', log, log] })
    await waitFor(async () => (await fetch(`${APP}/login`)).ok, 'the website')
  }
  const launchVoice = async () => {
    voice = spawn(PYTHON, ['tests/fake_voice.py'], {
      cwd: BACKEND,
      stdio: ['ignore', log, log],
      env: {
        ...process.env,
        VOICE_PORT: '8799',
        APP_URL: 'http://127.0.0.1:3100',
        VOICE_SERVICE_SECRET: SECRET,
        SARVAM_API_KEY: 'test-only',
        VOICE_DATA: data,
        RETRY_SECONDS: '1',
        CONNECT_SECONDS: '4',
      },
    })
    await waitFor(async () => (await fetch(`${VOICE}/live/transcript/x`)).status === 403, 'the voice service')
  }
  const kill = async (child, signal = 'SIGTERM') => {
    if (!child || child.exitCode !== null || child.signalCode) return
    child.kill(signal)
    await new Promise((resolve) => child.once('exit', resolve))
  }

  for (const port of [APP, VOICE]) {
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
    const caller = await one(
      `insert into ai_callers (workspace_id, name, language, greeting, instructions, collect)
       values ($1, $2, 'English', 'We keep your medical records safe.', 'Be polite', 'Name') returning id`,
      [id, `${tag} caller`],
    )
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
    for (const [name, value] of Object.entries(changes)) values.set(name, value)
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
  function call(who, { mode = 'close', hold = 4, leadId } = {}) {
    const child = spawn(
      PYTHON,
      ['tests/fake_browser.py', JSON.stringify({ base: APP, cookie: who.cookie, mode, hold, body: { callerId: who.callerId, leadId } })],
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
    return { started, audio, left: new Promise((resolve) => child.once('exit', resolve)), output }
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
    summaries: () => lines('summaries.log').length,
    failSummaries: (on) => (on ? writeFileSync(path.join(data, 'summary-fails'), '') : rmSync(path.join(data, 'summary-fails'), { force: true })),
    recording: (sessionId) => path.join(data, 'recordings', `${sessionId}.wav`),
    stopVoice: (signal) => kill(voice, signal),
    startVoice: launchVoice,
    stopApp: () => kill(app),
    startApp: launchApp,
    async stop() {
      await kill(voice)
      await kill(app)
      await db.end()
      await database.drop()
      if (process.env.KEEP_TEST_DATA) console.log('test data kept in', data)
      else rmSync(data, { recursive: true, force: true })
    },
  }
}
