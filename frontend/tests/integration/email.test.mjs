// Real delivery code against a stand-in for Resend: what would be sent, and what happens when it is refused.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { start } from './harness.mjs'

let t, resend, refuse = false
const received = []

before(
  async () => {
    resend = createServer((request, response) => {
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => {
        if (!refuse) received.push({ authorization: request.headers.authorization, ...JSON.parse(body) })
        response.writeHead(refuse ? 403 : 200, { 'Content-Type': 'application/json' }).end('{}')
      })
    })
    await new Promise((resolve) => resend.listen(3199, '127.0.0.1', resolve))
    t = await start({ RESEND_API_KEY: 're_test_stand_in', MAIL_FROM: 'UpliftCalls <hello@example.test>', RESEND_API_URL: 'http://127.0.0.1:3199/emails' })
  },
  { timeout: 120_000 },
)
after(async () => {
  await t?.stop()
  resend.close()
})

const linkTo = (email) => received.findLast((m) => m.to === email).text.match(/https?:\/\/\S+/)[0]

async function owner() {
  const who = { email: 'owner@example.test', password: 'owner-password-1' }
  await t.request('/api/auth/sign-up/email', { method: 'POST', body: { ...who, name: 'Owner', businessName: 'Mail Clinic', callbackURL: '/app' } })
  const { cookies } = await t.request(linkTo(who.email))
  await t.request('/app', { cookie: cookies })
  return { ...who, cookie: cookies }
}

test('sign-up confirmation and invitations are delivered through Resend, and a refusal is reported', async () => {
  const a = await owner()
  assert.equal(received[0].authorization, 'Bearer re_test_stand_in')
  assert.equal(received[0].from, 'UpliftCalls <hello@example.test>')
  assert.match(received[0].subject, /Confirm your email/)
  assert.equal(t.mail().length, 0) // nothing is written to the development folder

  const form = async () => (await t.forms('/app/team', a)).find((f) => f.html.includes('name="email"'))
  const sent = await t.submit(await form(), a, { email: 'colleague@example.test', role: 'member' })
  assert.match(sent.text, /Invitation sent to colleague@example\.test/)
  assert.match(linkTo('colleague@example.test'), /\/invite\//)

  refuse = true
  const refused = await t.submit(await form(), a, { email: 'other@example.test', role: 'member' })
  assert.match(refused.text, /could not be sent/)
  assert.equal(refused.text.includes('Invitation sent'), false)
  const { count } = await t.one(`select count(*)::int from invitations where email = 'other@example.test'`)
  assert.equal(count, 0)
})
