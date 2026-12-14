// Deleting a business or an account: who may, what stops at once, recovery, permanent removal, what is kept.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b, admin, member, webhookBefore
before(
  async () => {
    t = await start()
    a = await t.business('alpha')
    b = await t.business('beta')
    admin = await t.person('admin')
    member = await t.person('member')
    await join(a, admin, 'admin')
    await join(a, member, 'member')
    // The admin also works for the other business.
    await join(b, admin, 'member')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const join = (business, who, role) => t.db.query('insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)', [business.id, who.userId, role])
const count = async (query, values) => (await t.one(`select count(*)::int as n from ${query}`, values)).n
const workspace = (who) => t.one('select * from workspaces where id = $1', [who.id])
const deletion = (who) => t.one('select * from business_deletions where workspace_id = $1 order by id desc limit 1', [who.id])
const maintain = () => t.report({ type: 'maintenance' })
const signIn = async (who) => (who.cookie = (await t.request('/api/auth/sign-in/email', { method: 'POST', body: { email: who.email, password: who.password } })).cookies)
const webhook = (key) => t.request(`/api/webhook/leads/${key}`, { method: 'POST', body: { name: 'New person', phone: '9876500009' } })

async function formWith(page, who, ...parts) {
  const found = (await t.forms(page, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${page}`)
  return found
}

/** A lead, a finished call with its recording and unsent report, an appointment and an open invitation. */
async function customerData(who) {
  const lead = await t.one(`insert into leads (workspace_id, name, phone) values ($1, 'Secret Person', '+919876500001') returning id`, [who.id])
  const call = await t.savedCall(who, { state: 'COMPLETED', phone: '+919876500001' })
  await t.db.query('update calls set lead_id = $1, duration_sec = 75 where id = $2', [lead.id, call.id])
  await t.db.query(`insert into usage_events (workspace_id, session_id, agent, seconds, started_at) values ($1, $2, 'alpha caller', 75, now())`, [who.id, call.session_id])
  await t.db.query(`insert into appointments (workspace_id, name, starts_at) values ($1, 'Secret Person', now() + interval '2 days')`, [who.id])
  await t.db.query(`insert into invitations (workspace_id, email, role, token_hash, expires_at) values ($1, 'guest@example.test', 'member', $2, now() + interval '1 day')`, [who.id, `hash-${call.session_id}`])
  mkdirSync(path.dirname(t.recording(call.session_id)), { recursive: true })
  writeFileSync(t.recording(call.session_id), 'audio')
  return call
}

const tables = ['memberships', 'invitations', 'ai_callers', 'leads', 'calls', 'appointments', 'usage_events']
const holdings = async (who) => Object.fromEntries(await Promise.all(tables.map(async (name) => [name, await count(`${name} where workspace_id = $1`, [who.id])])))

describe('deleting a business', { timeout: 300_000 }, () => {
  let form, call, otherCall, held

  test('only an owner is offered it, and a forged request from an admin or member does nothing', async () => {
    call = await customerData(a)
    otherCall = await customerData(b)
    form = await formWith('/app/business', a, 'name="confirmName"')
    for (const who of [admin, member]) {
      await signIn(who)
      const offered = (await t.forms('/app/business', who)).filter((f) => f.html.includes('name="confirmName"'))
      assert.equal(offered.length, 0)
      await t.submit(form, who, { confirmName: 'Biz alpha' })
    }
    assert.equal((await workspace(a)).deletion_requested_at, null)
  })

  test('the exact business name must be typed', async () => {
    for (const confirmName of ['', 'biz alpha', 'Biz', 'Biz beta']) await t.submit(form, a, { confirmName })
    assert.equal((await workspace(a)).deletion_requested_at, null)
    assert.equal(await count('business_deletions'), 0)
  })

  test('requesting it stops everything at once and starts 30 days', async () => {
    webhookBefore = (await workspace(a)).webhook_key
    held = await holdings(a)
    const live = t.call(a, { hold: 30 })
    const { callId } = await live.started
    await live.audio

    await t.submit(form, a, { confirmName: 'Biz alpha' })

    const row = await workspace(a)
    assert.ok(row.deletion_requested_at)
    assert.notEqual(row.webhook_key, webhookBefore)
    for (const key of [webhookBefore, row.webhook_key]) assert.equal((await webhook(key)).status, 404)
    const record = await deletion(a)
    assert.equal(Math.round((record.purge_after - record.requested_at) / 86_400_000), 30)
    assert.equal(await count('invitations where workspace_id = $1', [a.id]), 0)
    await t.waitFor(async () => (await t.one('select state from calls where id = $1', [callId])).state === 'COMPLETED', 'the running call to be ended', 15_000)

    assert.equal((await t.request('/app', { cookie: a.cookie })).location, '/account')
    const offer = await t.request('/api/live-call', { method: 'POST', cookie: a.cookie, body: { action: 'offer', callerId: a.callerId, sdp: 'x', type: 'offer' } })
    assert.notEqual(offer.status, 200)
    // Someone whose only business it was is signed out; someone with another business works on there.
    assert.equal((await t.request('/app', { cookie: member.cookie })).location, '/login')
    const theirs = await t.request('/app', { cookie: admin.cookie })
    assert.equal(theirs.status, 200)
    assert.match(theirs.text, /Biz beta/)
    assert.doesNotMatch(theirs.text, /Biz alpha/)
    assert.equal((await t.request('/app', { cookie: `${admin.cookie}; org=${a.id}` })).text.includes('Biz alpha'), false)
    assert.ok(await t.mailFor(a.email, 'Biz alpha will be deleted'))
    assert.equal((await workspace(b)).deletion_requested_at, null)
  })

  test('nothing is removed during the 30 days', async () => {
    const before = await holdings(a)
    await maintain()
    assert.deepEqual(await holdings(a), before)
    assert.ok(existsSync(t.recording(call.session_id)))
  })

  test('only the owner can restore it, with its data', async () => {
    const cancel = await formWith('/account', a, 'Keep this business')
    await signIn(admin)
    await signIn(member)
    await t.submit(cancel, admin)
    await t.submit(cancel, member)
    assert.ok((await workspace(a)).deletion_requested_at)

    await t.submit(cancel, a)
    assert.equal((await workspace(a)).deletion_requested_at, null)
    assert.ok((await deletion(a)).cancelled_at)
    assert.equal((await t.request('/app', { cookie: a.cookie })).status, 200)
    const now = await holdings(a)
    assert.equal(now.leads, held.leads)
    assert.equal(now.appointments, held.appointments)
    assert.equal(now.memberships, held.memberships)
    assert.ok(existsSync(t.recording(call.session_id)))
    assert.equal((await webhook(webhookBefore)).status, 404) // the old link stays dead
    assert.equal((await webhook((await workspace(a)).webhook_key)).status, 201)
  })

  test('after the 30 days a failed removal is retried, and it can no longer be cancelled', async () => {
    await t.submit(await formWith('/app/business', a, 'name="confirmName"'), a, { confirmName: 'Biz alpha' })
    const cancel = await formWith('/account', a, 'Keep this business')
    await t.db.query(`update business_deletions set purge_after = now() - interval '1 second' where workspace_id = $1 and cancelled_at is null`, [a.id])
    await t.submit(cancel, a) // too late even before the job has run
    assert.ok((await workspace(a)).deletion_requested_at)

    await t.stopVoice()
    await maintain()
    let record = await deletion(a)
    assert.ok(record.started_at)
    assert.equal(record.completed_at, null)
    assert.ok(record.attempts >= 1)
    assert.match(record.last_error, /recording/)
    assert.equal(await count('workspaces where id = $1', [a.id]), 0)
    assert.ok(await count('pending_deletions where deletion_id = $1', [record.id]))
    assert.ok(existsSync(t.recording(call.session_id)))
    await t.submit(cancel, a)
    assert.equal((await deletion(a)).cancelled_at, null)

    // An unsent report on the voice service holds the words spoken on the call.
    const journal = path.join(t.data, 'callstate', `${call.session_id}.json`)
    mkdirSync(path.dirname(journal), { recursive: true })
    writeFileSync(journal, JSON.stringify({ sessionId: call.session_id, ended: false, connected: false }))
    await t.startVoice()
    await maintain()
    record = await deletion(a)
    assert.ok(record.completed_at)
    assert.equal(record.last_error, '')
    assert.equal(existsSync(t.recording(call.session_id)), false)
    assert.equal(existsSync(journal), false)
  })

  test('everything of that business is gone, and only that business', async () => {
    assert.deepEqual(await holdings(a), Object.fromEntries(tables.map((name) => [name, 0])))
    assert.equal(await count('pending_deletions'), 0)
    assert.equal((await t.one('select "businessName" from "user" where id = $1', [a.userId])).businessName, '')
    const other = await holdings(b)
    assert.ok(other.leads && other.calls && other.appointments && other.memberships && other.invitations)
    assert.ok(existsSync(t.recording(otherCall.session_id)))
    // Running the job again changes nothing.
    const before = await deletion(a)
    await maintain()
    assert.deepEqual(await deletion(a), before)
  })

  test('minute records are kept without customer information', async () => {
    const kept = await t.rows('select * from billing_records')
    assert.ok(kept.some((row) => row.seconds === 75))
    assert.deepEqual(Object.keys(kept[0]).sort(), ['deletion_id', 'id', 'seconds', 'started_at', 'workspace_id'])
    const audit = JSON.stringify(await t.rows('select * from business_deletions'))
    assert.doesNotMatch(audit, /Biz alpha|Secret Person|9876500001|example\.test/)
  })

  test('nobody can reach it afterwards', async () => {
    await signIn(admin)
    const page = await t.request('/app', { cookie: `${admin.cookie}; org=${a.id}` })
    assert.doesNotMatch(page.text, /Biz alpha|Secret Person/)
    assert.equal((await t.request(`/api/recording/${call.id}`, { cookie: admin.cookie })).status, 404)
    assert.equal(await count('business_deletions where workspace_id = $1 and completed_at is null and cancelled_at is null', [a.id]), 0)
  })
})

describe('deleting an account', { timeout: 200_000 }, () => {
  const gone = async (who) => (await count('"user" where id = $1', [who.userId])) === 0
  const erase = async (who, password = who.password) => t.submit(await formWith('/account', who, 'name="password"'), who, { password })

  test('the only owner is stopped until there is another owner, and the password is needed', async () => {
    assert.match((await erase(b)).text, /only owner of Biz beta/)
    assert.equal(await gone(b), false)

    const second = await t.person('second')
    await join(b, second, 'owner')
    assert.match((await erase(b, 'wrong-password')).text, /password is not right/)
    assert.equal(await gone(b), false)

    await t.db.query(`insert into demo_requests (name, email, business, phone) values ('B', $1, 'Biz', '9876500002')`, [b.email])
    await erase(b)
    assert.equal(await gone(b), true)
    assert.equal(await count('session where "userId" = $1', [b.userId]), 0)
    assert.equal(await count('account where "userId" = $1', [b.userId]), 0)
    assert.equal(await count('demo_requests where email = $1', [b.email]), 0)
    assert.equal(await count('account_deletions where user_id = $1', [b.userId]), 1)
    assert.ok(await count('leads where workspace_id = $1', [b.id])) // the business keeps its data
    assert.equal((await t.request('/app', { cookie: b.cookie })).location, '/login')
    b.second = second
  })

  test('a member can leave without touching the business', async () => {
    const helper = await t.person('helper')
    await join(b, helper, 'member')
    await erase(helper)
    assert.equal(await gone(helper), true)
    assert.equal(await count('memberships where workspace_id = $1 and role = $2', [b.id, 'owner']), 1)
  })

  test('an owner of a business waiting to be deleted must wait for it', async () => {
    const solo = await t.business('gamma')
    await t.submit(await formWith('/app/business', solo, 'name="confirmName"'), solo, { confirmName: 'Biz gamma' })
    assert.match((await erase(solo)).text, /Biz gamma/)
    assert.equal(await gone(solo), false)
  })

  test('two owners leaving at the same moment cannot leave a business without one', async () => {
    const one = await t.business('delta')
    const two = await t.person('two')
    await join(one, two, 'owner')
    const forms = await Promise.all([one, two].map((who) => formWith('/account', who, 'name="password"')))
    await Promise.all([one, two].map((who, i) => t.submit(forms[i], who, { password: who.password })))
    assert.equal(await count('memberships where workspace_id = $1 and role = $2', [one.id, 'owner']), 1)
    assert.equal(Number(await gone(one)) + Number(await gone(two)), 1)
  })

  test('the database itself refuses to leave a business without an owner', async () => {
    await assert.rejects(t.db.query(`delete from memberships where workspace_id = $1 and role = 'owner'`, [b.id]), /owner/)
    await assert.rejects(t.db.query(`update memberships set role = 'member' where workspace_id = $1`, [b.id]), /owner/)
    await assert.rejects(t.db.query('delete from "user" where id = $1', [b.second.userId]), /owner/)
    const ownerless = await count(`workspaces w where not exists (select 1 from memberships m where m.workspace_id = w.id and m.role = 'owner')`)
    assert.equal(ownerless, 0)
  })
})

test('deletions that cannot be done now do not hold up the others', async () => {
  // Two hundred the voice service refuses, queued before one it can do.
  await t.db.query(`insert into pending_deletions (session_id, created_at) select 'stuck-' || n, now() - interval '1 day' from generate_series(1, 200) n`)
  await t.db.query(`insert into pending_deletions (session_id) values ('00000000-0000-0000-0000-00000000abcd')`)
  await t.report({ type: 'maintenance' })
  await t.waitFor(async () => (await t.rows(`select 1 from pending_deletions where session_id like '00000000-%abcd'`)).length === 0, 'the good one', 30_000)
})

test('a deletion that was tried goes to the back of the queue, even if no answer came', async () => {
  const session = '00000000-0000-0000-0000-00000000beef'
  await t.stopVoice()
  await t.db.query('insert into pending_deletions (session_id) values ($1)', [session])
  await t.report({ type: 'maintenance' })
  const tried = () => t.one('select attempts, last_tried_at from pending_deletions where session_id = $1', [session])
  await t.waitFor(async () => (await tried())?.attempts === 1, 'the attempt to be noted', 30_000)
  assert.ok((await tried()).last_tried_at)
  await t.startVoice('a')
})
