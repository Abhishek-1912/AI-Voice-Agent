// Incoming calls with a practice phone company: a business asks for a number, the owner gives it, and calls to it are answered, saved and charged.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { signBody } from '../../lib/phone-number.ts'
import { start } from './harness.mjs'

const SECRET = 'telephony-test-secret'
let t, owner, a, b

before(
  async () => {
    t = await start({ OWNER_USER_ID: 'product-owner', CALL_PRICE_PAISE: '600', TELEPHONY_SECRET: SECRET })
    a = await t.business('alpha')
    b = await t.business('beta')
    owner = await t.person('boss')
    await t.db.query(`update "user" set email = 'moving-' || email where id = $1`, [owner.userId])
    await t.db.query(
      `insert into "user" select (jsonb_populate_record(u, jsonb_build_object('id', 'product-owner', 'email', $2::text, 'twoFactorEnabled', true))).* from "user" u where id = $1`,
      [owner.userId, owner.email],
    )
    for (const table of ['account', 'session']) await t.db.query(`update "${table}" set "userId" = 'product-owner' where "userId" = $1`, [owner.userId])
    await t.db.query(`delete from "user" where id = $1`, [owner.userId])
    owner.userId = 'product-owner'
  },
  { timeout: 120_000 },
)
after(() => t.stop())

async function formWith(page, who, ...parts) {
  const found = (await t.forms(page, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${page}`)
  return found
}
const numbersOf = (who) => t.rows('select * from phone_numbers where workspace_id = $1 order by id', [who.id])
const give = async (who, number) => t.submit(await formWith('/admin/numbers', owner, 'name="number"', 'Give this number'), owner, { business: String(who.id), number })
const practice = (who, number) => t.request('/api/live-call', { method: 'POST', cookie: who.cookie, body: { action: 'offer', number, sdp: 'x', type: 'offer' } })
const lastCall = (who) => t.one('select * from calls where workspace_id = $1 order by id desc limit 1', [who.id])
const callsOf = async (who) => (await t.rows('select id from calls where workspace_id = $1', [who.id])).length
const setBalance = async (who, paise) => {
  const now = Number((await t.one('select coalesce(sum(amount_paise), 0) as sum from wallet_entries where workspace_id = $1', [who.id])).sum)
  if (paise !== now) await t.db.query(`insert into wallet_entries (workspace_id, amount_paise, kind, ref) values ($1, $2, 'credit', gen_random_uuid()::text)`, [who.id, paise - now])
}
const provider = (payload, { secret = SECRET, signature } = {}) => {
  const body = JSON.stringify(payload)
  return t.request('/api/telephony/incoming', { method: 'POST', body, headers: { 'X-Telephony-Signature': signature ?? signBody(secret, body) } })
}

describe('phone numbers and incoming calls', { timeout: 300_000 }, () => {
  test('a business asks for a number once and sees that it is waiting', async () => {
    assert.match((await t.request('/app/numbers', { cookie: a.cookie })).text, /Ask for a number/)
    const form = await formWith('/app/numbers', a, 'Ask for a number')
    await t.submit(form, a)
    await t.submit(form, a)
    const rows = await numbersOf(a)
    assert.deepEqual(rows.map((r) => [r.status, r.number]), [['requested', null]])
    const page = (await t.request('/app/numbers', { cookie: a.cookie })).text
    assert.match(page, /Waiting for a number/)
    assert.doesNotMatch(page, /Ask for a number/)
    assert.match((await t.one(`select action from activity where workspace_id = $1 order by id desc limit 1`, [a.id])).action, /phone number/)
  })

  test('a waiting request can be taken back, and asked again', async () => {
    await t.submit(await formWith('/app/numbers', a, 'Cancel the request'), a)
    assert.deepEqual((await numbersOf(a)).map((r) => r.status), ['released'])
    await t.submit(await formWith('/app/numbers', a, 'Ask for a number'), a)
    assert.deepEqual((await numbersOf(a)).map((r) => r.status), ['released', 'requested'])
  })

  test('only the product owner sees the requests and can give a number', async () => {
    assert.equal((await t.request('/admin/numbers', { cookie: a.cookie })).status, 404)
    const page = (await t.request('/admin/numbers', { cookie: owner.cookie })).text
    assert.match(page, /Biz alpha/)
    assert.match(page, /Waiting for a number/)
    const form = await formWith('/admin/numbers', owner, 'Give this number')
    await t.submit(form, a, { business: String(a.id), number: '+91 98765 43210' })
    assert.equal((await numbersOf(a)).at(-1).status, 'requested')
  })

  test('a number that is not a whole phone number is refused; a good one answers the request', async () => {
    await give(a, '12345')
    assert.equal((await numbersOf(a)).at(-1).status, 'requested')
    await give(a, '+91 98765 43210')
    const row = (await numbersOf(a)).at(-1)
    assert.deepEqual([row.status, row.number], ['active', '+919876543210'])
    assert.ok(row.activated_at)
    const page = (await t.request('/app/numbers', { cookie: a.cookie })).text
    assert.match(page, /\+91 98765 43210/)
    assert.match(page, /No AI employee answers it yet/)
  })

  test('one number goes to one business, and a business has one number', async () => {
    await give(b, '98765 43210')
    assert.equal((await numbersOf(b)).length, 0)
    await give(a, '98765 11111')
    assert.equal((await numbersOf(a)).at(-1).number, '+919876543210')
  })

  test('a practice call is refused while no AI employee answers the number', async () => {
    const before = await callsOf(a)
    const refused = await practice(a, '+919876543210')
    assert.match(JSON.stringify(refused.json), /No AI employee answers/)
    assert.equal(await callsOf(a), before)
  })

  test('an AI employee is chosen for the phone on its Channels tab, and replaced by another choice', async () => {
    const page = `/app/agents/${a.callerId}?tab=channels`
    await t.submit(await formWith(page, a, 'Answer the phone number'), a)
    assert.equal((await t.one(`select agent_id from agent_channels where workspace_id = $1 and channel = 'phone'`, [a.id])).agent_id, a.callerId)
    assert.match((await t.request(page, { cookie: a.cookie })).text, /Stop answering the phone number/)
    assert.match((await t.request('/app/numbers', { cookie: a.cookie })).text, /Try it: a practice call/)
  })

  test('a practice call (TEST MODE) is answered and saved as a phone call, and costs nothing', async () => {
    await setBalance(a, 10000)
    const answered = await practice(a, '98765 43210')
    assert.equal(answered.status, 200, answered.text)
    const row = await lastCall(a)
    assert.deepEqual([row.channel, row.direction, row.is_test, row.phone, row.campaign], ['phone', 'Inbound', true, '+910000000000', 'Practice call'])
    assert.equal(row.ai_caller_id, a.callerId)
    await t.report(t.endedEvent(a, row, { seconds: 60 }))
    await t.finished(row.id)
    assert.equal((await t.rows(`select 1 from wallet_entries where workspace_id = $1 and ref = $2`, [a.id, row.session_id])).length, 0)
    assert.equal((await t.rows(`select 1 from usage_events where session_id = $1`, [row.session_id])).length, 1, 'the minutes still count towards the daily limit')
  })

  test('nobody can practice-call another business’s number', async () => {
    await setBalance(b, 10000)
    await t.db.query(`insert into agent_channels (workspace_id, channel, agent_id) values ($1, 'phone', $2)`, [b.id, b.callerId])
    const before = await callsOf(b)
    const refused = await practice(b, '+919876543210')
    assert.match(JSON.stringify(refused.json), /not in use/)
    assert.equal(await callsOf(b), before)
    assert.equal(await callsOf(a) > 0, true)
  })

  test('the phone company’s call needs the right signature on the exact body', async () => {
    const call = { to: '+919876543210', from: '+919000000001', sdp: 'x' }
    assert.equal((await provider(call, { signature: 'nope' })).status, 403)
    assert.equal((await provider(call, { secret: 'other' })).status, 403)
    assert.equal((await t.request('/api/telephony/incoming', { method: 'POST', body: call })).status, 403)
    assert.equal((await provider({ to: '+919876543210', from: '', sdp: 'x' })).status, 400)
    assert.equal((await provider({ to: 5, from: '+91900', sdp: 'x' })).status, 400)
  })

  test('a call from the phone company is answered and saved as an incoming call', async () => {
    await setBalance(a, 10000)
    const answered = await provider({ to: '+91 98765 43210', from: '+919000000001', sdp: 'x' })
    assert.equal(answered.status, 200, answered.text)
    assert.equal(answered.json.accept, true)
    const row = await lastCall(a)
    assert.equal(row.id, answered.json.callId)
    assert.deepEqual([row.channel, row.direction, row.is_test, row.phone, row.campaign], ['phone', 'Inbound', false, '+919000000001', 'Incoming call'])
  })

  test('an unknown number is refused without making a call', async () => {
    const before = await callsOf(a)
    const refused = await provider({ to: '+919111111111', from: '+919000000001', sdp: 'x' })
    assert.deepEqual([refused.status, refused.json.accept, refused.json.reason], [200, false, 'unknown_number'])
    assert.equal(await callsOf(a), before)
  })

  test('a call is refused when the wallet cannot pay, and answered again once it can', async () => {
    await setBalance(a, 0)
    const before = await callsOf(a)
    const refused = await provider({ to: '+919876543210', from: '+919000000001', sdp: 'x' })
    assert.deepEqual([refused.json.accept, refused.json.reason], [false, 'wallet'])
    assert.equal(await callsOf(a), before)
    // A practice call needs no money and holds none. The real calls left running above are ended first.
    await t.db.query(`update calls set state = 'COMPLETED' where workspace_id = $1`, [a.id])
    const practised = await practice(a, '+919876543210')
    assert.equal(practised.status, 200, practised.text)
    await setBalance(a, 600)
    assert.equal((await provider({ to: '+919876543210', from: '+919000000001', sdp: 'x' })).json.accept, true, 'the running practice call holds no money')
    await t.db.query(`update calls set state = 'COMPLETED' where workspace_id = $1`, [a.id])
    await setBalance(a, 10000)
    assert.equal((await provider({ to: '+919876543210', from: '+919000000001', sdp: 'x' })).json.accept, true)
  })

  test('a business that is blocked cannot take incoming calls', async () => {
    await t.db.query('update workspaces set blocked_at = now() where id = $1', [a.id])
    const refused = await provider({ to: '+919876543210', from: '+919000000001', sdp: 'x' })
    assert.equal(refused.json.accept, false)
    await t.db.query('update workspaces set blocked_at = null where id = $1', [a.id])
  })

  test('a paused number refuses calls; resuming takes them again; only the owner can change it', async () => {
    const row = (await numbersOf(a)).at(-1)
    const pause = await formWith('/admin/numbers', owner, 'name="move" value="pause"')
    await t.submit(pause, a)
    assert.equal((await numbersOf(a)).at(-1).status, 'active')
    await t.submit(pause, owner)
    assert.equal((await numbersOf(a)).at(-1).status, 'paused')
    const refused = await provider({ to: row.number, from: '+919000000001', sdp: 'x' })
    assert.deepEqual([refused.json.accept, refused.json.reason], [false, 'paused'])
    assert.match((await t.request('/app/numbers', { cookie: a.cookie })).text, /not taking calls/)
    await t.submit(await formWith('/admin/numbers', owner, 'name="move" value="resume"'), owner)
    assert.equal((await numbersOf(a)).at(-1).status, 'active')
  })

  test('a released number is free for another business, and its old owner can ask again', async () => {
    await t.submit(await formWith('/admin/numbers', owner, 'name="move" value="release"', `value="${(await numbersOf(a)).at(-1).id}"`), owner)
    assert.equal((await numbersOf(a)).at(-1).status, 'released')
    assert.deepEqual((await provider({ to: '+919876543210', from: '+919000000001', sdp: 'x' })).json.reason, 'unknown_number')
    await give(b, '+919876543210')
    assert.deepEqual((await numbersOf(b)).map((r) => [r.status, r.number]), [['active', '+919876543210']])
    await t.submit(await formWith('/app/numbers', a, 'Ask for a number'), a)
    assert.equal((await numbersOf(a)).at(-1).status, 'requested')
  })

  test('an agent that is not live cannot answer; a business sees only its own number', async () => {
    await t.db.query(`update ai_callers set status = 'paused' where id = $1`, [b.callerId])
    const refused = await provider({ to: '+919876543210', from: '+919000000001', sdp: 'x' })
    assert.equal(refused.json.accept, false)
    await t.db.query(`update ai_callers set status = 'published' where id = $1`, [b.callerId])
    assert.doesNotMatch((await t.request('/app/numbers', { cookie: a.cookie })).text, /98765 43210/)
    assert.match((await t.request('/app/numbers', { cookie: b.cookie })).text, /98765 43210/)
  })
})
