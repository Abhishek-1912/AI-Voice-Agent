// Several people in one business: invitations, roles, and keeping businesses apart.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { APP, start } from './harness.mjs'

let t, a, b, admin, member
before(
  async () => {
    t = await start()
    a = await t.business('alpha')
    b = await t.business('beta')
    admin = await t.person('admin')
    member = await t.person('member')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const count = async (query, values) => (await t.one(query, values)).count
const roleOf = async (workspace, who) => (await t.one('select role from memberships where workspace_id = $1 and user_id = $2', [workspace.id, who.userId]))?.role

/** Adds new cookies, keeping only the latest choice of business. */
const jar = (old, added) => [old, added].filter(Boolean).join('; ').replace(/org=\d+; (?=.*org=)/g, '')

async function formWith(page, who, ...parts) {
  const found = (await t.forms(page, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${page}`)
  return found
}

async function invite(by, email, role) {
  const sent = t.mail().length
  const answer = await t.submit(await formWith('/app/team', by, 'name="email"'), by, { email, role })
  if (t.mail().length === sent) return { answer }
  return { answer, path: new URL(t.linkIn(await t.mailFor(email, 'You are invited'))).pathname }
}

/** Opens the invitation and presses Join. Returns the person with their cookie for that business. */
async function accept(who, path) {
  const answer = await t.submit(await formWith(path, who, 'name="token"'), who)
  who.cookie = jar(who.cookie, answer.cookies)
  return answer
}

describe('invitations', { timeout: 200_000 }, () => {
  test('an invited person joins the business with the chosen role', async () => {
    const { path } = await invite(a, admin.email, 'admin')
    await accept(admin, path)
    assert.equal(await roleOf(a, admin), 'admin')
    const { path: second } = await invite(a, member.email, 'member')
    await accept(member, second)
    assert.equal(await roleOf(a, member), 'member')
    // They joined; they did not get a business of their own.
    assert.equal(await count('select count(*)::int from memberships where user_id = $1', [member.userId]), 1)
    assert.match((await t.request('/app', { cookie: member.cookie })).text, /Biz alpha/)
  })

  test('the link works once, only for that email, and not after it expires or is cancelled', async () => {
    const stranger = await t.person('stranger')
    const guest = await t.person('guest')
    const { path } = await invite(a, guest.email, 'member')

    assert.match((await t.request(path, { cookie: stranger.cookie })).text, /sent to another email address/)
    assert.equal((await t.request(path)).status, 200) // signed out: asks to sign in, reveals no business data
    assert.equal(await roleOf(a, stranger), undefined)

    await t.db.query(`update invitations set expires_at = now() - interval '1 second' where email = $1`, [guest.email])
    assert.match((await t.request(path, { cookie: guest.cookie })).text, /no longer valid/)

    const { path: fresh } = await invite(a, guest.email, 'member')
    const form = await formWith(fresh, guest, 'name="token"')
    await t.submit(await formWith('/app/team', a, guest.email, 'Cancel'), a)
    await t.submit(form, guest)
    assert.equal(await roleOf(a, guest), undefined)

    const { path: last } = await invite(a, guest.email, 'member')
    const join = await formWith(last, guest, 'name="token"')
    await t.submit(join, guest)
    await t.db.query('delete from memberships where user_id = $1', [guest.userId])
    await t.submit(join, guest)
    assert.equal(await roleOf(a, guest), undefined)
  })

  test('someone who has no account can sign up from the link and lands in that business', async () => {
    const email = 'newcomer@example.test'
    const { path } = await invite(a, email, 'member')
    assert.match((await t.request(path)).text, new RegExp(`/signup\\?next=${encodeURIComponent(path)}`))
    await t.request('/api/auth/sign-up/email', { method: 'POST', body: { email, password: 'long-password', name: 'New', businessName: 'My business', callbackURL: path } })
    const verified = await t.request(t.linkIn(await t.mailFor(email, 'Confirm')))
    assert.equal(new URL(verified.location, APP).pathname, path)
    const newcomer = { cookie: verified.cookies }
    await accept(newcomer, path)
    assert.equal(await count('select count(*)::int from memberships m join "user" u on u.id = m.user_id where u.email = $1', [email]), 1)
  })
})

describe('what each role may do', { timeout: 200_000 }, () => {
  let call, lead

  before(async () => {
    lead = await t.one(`insert into leads (workspace_id, name, phone, consent) values ($1, 'Shared Person', '+919876500001', 'Verified') returning id`, [a.id])
    const browser = t.call({ ...member, callerId: a.callerId }, { hold: 4 })
    const started = await browser.started
    assert.equal(started.status, 200) // members can make test calls
    await browser.left
    call = await t.finished(started.callId)
  })

  test('a member sees the business data and their calls count for the business', async () => {
    assert.equal(call.workspace_id, a.id)
    assert.equal(await count('select count(*)::int from usage_events where workspace_id = $1', [a.id]), 1)
    assert.match((await t.request('/app/leads', { cookie: member.cookie })).text, /Shared Person/)
    assert.equal((await t.request(`/api/recording/${call.id}`, { cookie: member.cookie })).status, 200)
    await t.submit(await formWith('/app/appointments', member, 'name="startsAt"'), member, { name: 'Added by member', startsAt: '2027-03-02T11:00' })
    assert.equal(await count(`select count(*)::int from appointments where workspace_id = $1 and name = 'Added by member'`, [a.id]), 1)
  })

  test('a member cannot delete, change settings, import, manage the team or see secrets', async () => {
    for (const path of [`/api/calls/${call.id}`, `/api/calls/${call.id}/recording`, `/api/leads/${lead.id}`, `/api/ai-callers/${a.callerId}`]) {
      assert.equal((await t.request(path, { method: 'DELETE', cookie: member.cookie })).status, 403, path)
    }
    // Forms only an admin is shown, sent by the member anyway.
    const csv = new File(['name,phone\nImported,9876500003'], 'leads.csv', { type: 'text/csv' })
    await t.submit(await formWith('/app/leads', admin, 'type="file"'), member, { file: csv })
    assert.equal(await count(`select count(*)::int from leads where name = 'Imported'`), 0)
    await t.submit(await formWith('/app/business', admin, 'name="fees"'), member, { fees: 'changed by member' })
    await t.submit(await formWith(`/app/agents/${a.callerId}`, admin, 'name="description"'), member, { name: 'changed by member' })
    await t.submit(await formWith('/app/team', admin, 'name="email"'), member, { email: 'friend@example.test', role: 'member' })
    await t.submit(await formWith('/app/team', a, admin.userId, 'Remove'), member)
    assert.notEqual((await t.one('select fees from workspaces where id = $1', [a.id])).fees, 'changed by member')
    assert.equal((await t.one('select draft from ai_callers where id = $1', [a.callerId])).draft.name, 'alpha caller')
    assert.equal(await count(`select count(*)::int from invitations where email = 'friend@example.test'`), 0)
    assert.equal(await roleOf(a, admin), 'admin')
    const { key } = await t.one('select webhook_key as key from workspaces where id = $1', [a.id])
    assert.equal((await t.request('/app/leads', { cookie: member.cookie })).text.includes(key), false)
    assert.ok((await t.request('/app/leads', { cookie: admin.cookie })).text.includes(key))
    assert.match((await t.request('/app/billing', { cookie: member.cookie })).text, /Only an owner or admin/)
  })

  test('an admin changes settings but not roles, and cannot touch owners or other admins', async () => {
    await t.submit(await formWith('/app/business', admin, 'name="fees"'), admin, { fees: 'set by admin' })
    assert.equal((await t.one('select fees from workspaces where id = $1', [a.id])).fees, 'set by admin')
    const roleForm = await formWith('/app/team', a, member.userId, 'name="role"')
    await t.submit(roleForm, admin, { role: 'owner' })
    assert.equal(await roleOf(a, member), 'member')
    await t.submit(await formWith('/app/team', a, member.userId, 'Remove'), admin, { userId: a.userId })
    assert.equal(await roleOf(a, a), 'owner')
    const { answer } = await invite(admin, 'boss@example.test', 'owner')
    assert.equal(answer.status, 200)
    assert.equal(await count(`select count(*)::int from invitations where email = 'boss@example.test'`), 0)
  })

  test('an owner changes roles, and a business always keeps an owner', async () => {
    const roleForm = await formWith('/app/team', a, member.userId, 'name="role"')
    await t.submit(roleForm, a, { role: 'admin' })
    assert.equal(await roleOf(a, member), 'admin')
    await t.submit(roleForm, a, { role: 'member' })
    await t.submit(roleForm, a, { userId: a.userId, role: 'member' })
    assert.equal(await roleOf(a, a), 'owner')
    await t.submit(await formWith('/app/team', a, member.userId, 'Remove'), a, { userId: a.userId })
    assert.equal(await roleOf(a, a), 'owner')
  })
})

describe('businesses stay apart', { timeout: 200_000 }, () => {
  test('choosing another business in the cookie does nothing for a non-member', async () => {
    const forged = `${member.cookie}; org=${b.id}`
    const page = await t.request('/app', { cookie: forged })
    assert.equal(page.text.includes('Biz beta'), false)
    assert.equal((await t.request(`/api/ai-callers/${b.callerId}`, { method: 'DELETE', cookie: forged })).status, 403)
  })

  test('another business cannot change this team or use its invitations', async () => {
    // Naming their own business, as a forger would, so it is the separation between businesses that refuses.
    await t.submit(await formWith('/app/team', a, member.userId, 'Remove'), b, { org: String(b.id) })
    await t.submit(await formWith('/app/team', a, member.userId, 'name="role"'), b, { org: String(b.id), role: 'owner' })
    assert.equal(await roleOf(a, member), 'member')
    assert.equal(await roleOf(b, member), undefined)
    assert.equal((await t.request('/app/team', { cookie: b.cookie })).text.includes(member.email), false)
  })

  test('a person in two businesses works in one at a time', async () => {
    const { path } = await invite(b, member.email, 'member')
    await accept(member, path) // accepting switches to beta
    let page = await t.request('/app/leads', { cookie: member.cookie })
    assert.equal(page.text.includes('Shared Person'), false)
    const toAlpha = await t.submit(await formWith('/app/team', member, 'name="workspaceId"'), member, { workspaceId: String(a.id) })
    member.cookie = jar(member.cookie, toAlpha.cookies)
    page = await t.request('/app/leads', { cookie: member.cookie })
    assert.match(page.text, /Shared Person/)
  })

  test('a removed person loses access at once', async () => {
    const call = await t.one('select id from calls where workspace_id = $1 limit 1', [a.id])
    await t.submit(await formWith('/app/team', a, member.userId, 'Remove'), a)
    assert.equal(await roleOf(a, member), undefined)
    assert.equal((await t.request(`/api/recording/${call.id}`, { cookie: member.cookie })).status, 404)
    assert.equal((await t.request('/app/leads', { cookie: member.cookie })).text.includes('Shared Person'), false)
  })
})

test('owners and admins can rename the business; members cannot, even with a forged form', async () => {
  const form = await formWith('/app/business', a, 'name="address"')
  const nameOf = async () => (await t.one('select name from workspaces where id = $1', [a.id])).name
  await t.submit(form, a, { name: '  Alpha Care  ' })
  assert.equal(await nameOf(), 'Alpha Care')
  await t.submit(form, member, { name: 'Taken Over' })
  assert.equal(await nameOf(), 'Alpha Care')
  await t.submit(form, a, { name: '   ' })
  assert.equal(await nameOf(), 'Alpha Care')
  const other = await t.one('select name from workspaces where id = $1', [b.id])
  assert.equal(other.name, 'Biz beta')
  await t.submit(form, a, { name: 'Biz alpha' })
})

describe('invitation emails are limited', { timeout: 100_000 }, () => {
  let c
  before(async () => (c = await t.business('gamma')))

  test('one address gets three a day, however the invitation is repeated', async () => {
    for (let i = 0; i < 3; i++) assert.ok((await invite(c, 'target@example.test', 'member')).path, `invitation ${i + 1}`)
    assert.equal((await invite(c, 'target@example.test', 'member')).path, undefined)
    await t.submit(await formWith('/app/team', c, 'target@example.test', 'Cancel'), c) // cancelling does not reset it
    assert.equal((await invite(c, 'target@example.test', 'member')).path, undefined)
  })

  test('one business sends twenty a day', async () => {
    await t.rows(`insert into invitation_sends (workspace_id, sender_id, recipient_hash) select $1, 'x', 'h' || n from generate_series(1, 17) n`, [c.id])
    assert.equal((await invite(c, 'one-more@example.test', 'member')).path, undefined)
  })

  test('a business name cannot put a link in the email, and ordinary names stay readable', async () => {
    const d = await t.business('delta')
    await t.rows(`update workspaces set name = 'Dr.Reddy Dental - win at http://bad.example/x or claim.example.com or 203.0.113.9/pay' where id = $1`, [d.id])
    await invite(d, 'friend@example.test', 'member')
    const sent = await t.mailFor('friend@example.test', 'You are invited')
    assert.match(JSON.stringify(sent), /Dr\. Reddy Dental/)
    assert.doesNotMatch(JSON.stringify(sent), /bad\.example|claim\.example|203\.0\.113/)
  })
})

describe('an invitation is only as good as its sender', { timeout: 200_000 }, () => {
  /** A business of its own, with a second person in it with the given role. */
  async function teamWith(tag, role) {
    const owner = await t.business(tag)
    const other = await t.person(`${tag}-second`)
    await accept(other, (await invite(owner, other.email, role)).path)
    return { owner, other }
  }
  const waiting = (email) => count('select count(*)::int from invitations where email = $1 and accepted_at is null', [email])

  test('removing the sender cancels what they sent', async () => {
    const { owner, other } = await teamWith('eps', 'admin')
    const guest = await t.person('eps-guest')
    const { path } = await invite(other, guest.email, 'member')
    const join = await formWith(path, guest, 'name="token"')
    await t.submit(await formWith('/app/team', owner, other.userId, 'Remove'), owner)
    assert.equal(await waiting(guest.email), 0)
    assert.match((await t.request(path, { cookie: guest.cookie })).text, /no longer valid/)
    await t.submit(join, guest)
    assert.equal(await roleOf(owner, guest), undefined)
  })

  test('a demoted sender keeps only the invitations their new role could send', async () => {
    const { owner, other } = await teamWith('zeta', 'owner')
    await invite(other, 'future-admin@example.test', 'admin')
    const guest = await t.person('zeta-guest')
    const { path } = await invite(other, guest.email, 'member')
    await t.submit(await formWith('/app/team', owner, other.userId, 'name="role"'), owner, { role: 'admin' })
    assert.equal(await roleOf(owner, other), 'admin')
    assert.equal(await waiting('future-admin@example.test'), 0)
    await accept(guest, path)
    assert.equal(await roleOf(owner, guest), 'member')
  })

  test('an invitation whose sender is no longer in the team cannot be accepted', async () => {
    const { owner, other } = await teamWith('eta', 'admin')
    const guest = await t.person('eta-guest')
    const { path } = await invite(other, guest.email, 'member')
    const join = await formWith(path, guest, 'name="token"')
    // Gone by another road, such as deleting their account.
    await t.db.query('delete from memberships where user_id = $1 and workspace_id = $2', [other.userId, owner.id])
    assert.match((await t.request(path, { cookie: guest.cookie })).text, /no longer valid/)
    await t.submit(join, guest)
    assert.equal(await roleOf(owner, guest), undefined)
  })
})

describe('a save goes to the business shown on the page, or nowhere', { timeout: 200_000 }, () => {
  let both, first, second, oldTab, switched

  before(async () => {
    first = await t.business('theta')
    second = await t.business('iota')
    both = { ...first }
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, [second.id, both.userId])
    oldTab = { cookie: jar(both.cookie, `org=${first.id}`) }
    switched = { cookie: jar(both.cookie, `org=${second.id}`) } // what another tab left behind
  })

  const both2 = async (query) => [(await t.one(query, [first.id])), (await t.one(query, [second.id]))]
  const state = () =>
    both2(`select
      (select fees from workspaces where id = $1) as fees,
      (select draft ->> 'name' from ai_callers where workspace_id = $1 order by id limit 1) as caller,
      (select count(*)::int from ai_callers where workspace_id = $1) as callers,
      (select count(*)::int from appointments where workspace_id = $1) as appointments,
      (select count(*)::int from leads where workspace_id = $1) as leads,
      (select count(*)::int from invitations where workspace_id = $1) as invitations,
      (select deletion_requested_at from workspaces where id = $1) as deleting`)

  const csv = () => new File(['name,phone\nImported,9876500009'], 'leads.csv', { type: 'text/csv' })
  const cases = [
    ['business info', '/app/business', ['name="fees"'], () => ({ fees: 'from the old tab' })],
    ['an AI employee', () => `/app/agents/${first.callerId}`, ['name="description"'], () => ({ name: 'renamed from the old tab' })],
    ['an appointment', '/app/appointments', ['name="startsAt"'], () => ({ name: 'Old tab', startsAt: '2027-03-03T11:00' })],
    ['imported leads', '/app/leads', ['type="file"'], () => ({ file: csv() })],
    ['an invitation', '/app/team', ['name="email"'], () => ({ email: 'from-old-tab@example.test', role: 'member' })],
    ['deleting the business', '/app/business', ['name="confirmName"'], () => ({ confirmName: 'Biz iota' })],
  ]

  for (const [what, page, parts, changes] of cases) {
    test(`an old tab cannot change ${what}`, async () => {
      const form = await formWith(typeof page === 'function' ? page() : page, oldTab, ...parts)
      const before = await state()
      const answer = await t.submit(form, switched, changes())
      assert.deepEqual(await state(), before)
      assert.match(answer.text, /switched business/)
    })
  }

  test('a form that does not name a business is refused', async () => {
    const form = await formWith('/app/business', oldTab, 'name="fees"')
    const before = await state()
    await t.submit({ ...form, fields: form.fields.filter(([name]) => name !== 'org') }, oldTab, { fees: 'no business named' })
    assert.deepEqual(await state(), before)
  })

  test('the same forms work when the page and the choice agree', async () => {
    await t.submit(await formWith('/app/business', switched, 'name="fees"'), switched, { fees: 'for iota' })
    assert.equal((await t.one('select fees from workspaces where id = $1', [second.id])).fees, 'for iota')
  })

  test('starting a call or deleting from an old tab reaches nothing', async () => {
    const lead = await t.one(`insert into leads (workspace_id, name, phone) values ($1, 'Stays', '+919876500010') returning id`, [first.id])
    const call = await t.request('/api/live-call', { method: 'POST', cookie: switched.cookie, body: { action: 'offer', callerId: first.callerId, sdp: 'x' } })
    assert.equal(call.status, 404)
    assert.equal((await t.request(`/api/leads/${lead.id}`, { method: 'DELETE', cookie: switched.cookie })).status, 404)
    assert.equal(await count('select count(*)::int from leads where id = $1', [lead.id]), 1)
  })
})
