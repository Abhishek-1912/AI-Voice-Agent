// A person changes their own name and password.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { start } from './harness.mjs'

let t, who
before(
  async () => {
    t = await start()
    who = await t.person('changer')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const signIn = (password) => t.request('/api/auth/sign-in/email', { method: 'POST', body: { email: who.email, password } })
const post = (path, body, cookie) => t.request(`/api/auth/${path}`, { method: 'POST', cookie, body })
const signedIn = async (cookie) => Boolean((await t.request('/api/auth/get-session', { cookie })).json?.user)
const nameNow = async () => (await t.one('select name from "user" where id = $1', [who.userId])).name

test('the account page offers both changes', async () => {
  const page = (await t.request('/account', { cookie: who.cookie })).text
  assert.match(page, /Your name/)
  assert.match(page, /Current password/)
})

test('a person changes their name; an empty or very long one is refused', async () => {
  assert.equal((await post('update-user', { name: '  Sita Rao  ' }, who.cookie)).status, 200)
  assert.equal(await nameNow(), 'Sita Rao')
  for (const name of ['', '   ', 'x'.repeat(101), 5]) {
    assert.equal((await post('update-user', { name }, who.cookie)).status, 400, String(name).slice(0, 10))
  }
  assert.equal(await nameNow(), 'Sita Rao')
})

test('changing the password needs the old one and signs out the other devices', async () => {
  const otherDevice = (await signIn(who.password)).cookies
  assert.equal(await signedIn(otherDevice), true)
  const newPassword = `${who.password}-new`
  const wrong = await post('change-password', { currentPassword: 'not-the-password', newPassword }, who.cookie)
  assert.equal(wrong.status, 400)
  assert.equal(await signedIn(otherDevice), true)
  // Asking to keep the other sessions is not allowed.
  const changed = await post('change-password', { currentPassword: who.password, newPassword, revokeOtherSessions: false }, who.cookie)
  assert.equal(changed.status, 200, changed.text)
  assert.equal(await signedIn(otherDevice), false)
  assert.equal(await signedIn(who.cookie), false)
  assert.equal(await signedIn(changed.cookies), true, 'this browser gets a new session')
  assert.equal((await signIn(who.password)).status, 401)
  assert.equal((await signIn(newPassword)).status, 200)
})
