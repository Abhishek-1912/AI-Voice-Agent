import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sendThroughResend } from '../../lib/resend.ts'

const mail = { to: 'a@example.test', subject: 'Hello', text: 'Body' }
const account = { RESEND_API_KEY: 're_test_key', MAIL_FROM: 'UpliftCalls <hello@example.test>' }
const answers = (status, seen = []) => async (url, init) => (seen.push({ url, init }), new Response('{}', { status }))

test('the email is sent to Resend with the key and sender from the settings', async () => {
  const seen = []
  assert.deepEqual(await sendThroughResend(mail, account, answers(200, seen)), { ok: true, status: 200 })
  assert.equal(seen[0].url, 'https://api.resend.com/emails')
  assert.equal(seen[0].init.headers.Authorization, 'Bearer re_test_key')
  assert.deepEqual(JSON.parse(seen[0].init.body), { from: account.MAIL_FROM, ...mail })
})

test('a refused email and an unreachable Resend are failures, not successes', async () => {
  assert.deepEqual(await sendThroughResend(mail, account, answers(403)), { ok: false, status: 403 })
  const down = async () => Promise.reject(new Error('network'))
  assert.deepEqual(await sendThroughResend(mail, account, down), { ok: false, status: 0 })
})
