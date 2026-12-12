import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { APP, start } from './harness.mjs'

let t
before(async () => (t = await start()), { timeout: 120_000 })
after(() => t.stop())

const email = 'person@example.test'
const post = (path, body, extra) => t.request(path, { method: 'POST', body, ...extra })
const signIn = (password, extra) => post('/api/auth/sign-in/email', { email, password }, extra)

describe('email verification and password reset', { timeout: 120_000 }, () => {
  let first

  test('a new account has no session and cannot sign in before the email is confirmed', async () => {
    const signup = await post('/api/auth/sign-up/email', { email, password: 'first-password', name: 'P', businessName: 'B', callbackURL: '/app' })
    assert.equal(signup.status, 200)
    assert.equal(signup.cookies.includes('session_token'), false)
    const early = await signIn('first-password')
    assert.equal(early.status, 403)
    assert.equal(early.json.code, 'EMAIL_NOT_VERIFIED')
  })

  test('the emailed link confirms the account and signs in', async () => {
    const verified = await t.request(t.linkIn(await t.mailFor(email, 'Confirm')))
    assert.equal(verified.status, 302)
    assert.equal((await t.request('/app', { cookie: verified.cookies })).status, 200)
    const login = await signIn('first-password')
    assert.equal(login.status, 200)
    first = login.cookies
  })

  test('a made-up verification link is refused', async () => {
    const bad = await t.request('/api/auth/verify-email?token=not-a-token&callbackURL=/app')
    assert.equal(bad.cookies.includes('session_token'), false)
  })

  test('asking to reset an unknown email looks the same and sends nothing', async () => {
    const before = t.mail().length
    const known = await post('/api/auth/request-password-reset', { email, redirectTo: '/reset-password' })
    const unknown = await post('/api/auth/request-password-reset', { email: 'nobody@example.test', redirectTo: '/reset-password' })
    assert.equal(known.status, 200)
    assert.deepEqual(unknown.json, known.json)
    await t.mailFor(email, 'Reset')
    assert.equal(t.mail().length, before + 1)
  })

  test('the reset link changes the password once and signs out old sessions', async () => {
    const link = t.linkIn(await t.mailFor(email, 'Reset'))
    const opened = await t.request(link)
    const token = new URL(opened.location, APP).searchParams.get('token')
    assert.ok(token)
    assert.equal((await t.request(`/reset-password?token=${token}`)).status, 200)
    assert.equal((await post('/api/auth/reset-password', { token, newPassword: 'short' })).status, 400)
    assert.equal((await post('/api/auth/reset-password', { token, newPassword: 'second-password' })).status, 200)
    assert.equal((await post('/api/auth/reset-password', { token, newPassword: 'third-password' })).status, 400)
    assert.equal((await signIn('first-password')).status, 401)
    assert.equal((await signIn('second-password')).status, 200)
    assert.equal((await t.request('/app', { cookie: first })).location, '/login')
  })

  test('repeated wrong passwords from one address are slowed down', async () => {
    const codes = []
    for (let i = 0; i < 6; i++) codes.push((await signIn('wrong-password', { ip: '10.9.9.9' })).status)
    assert.ok(codes.includes(429), String(codes))
  })
})
