// The activity record: who changed what in a business.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, other, member
before(
  async () => {
    t = await start()
    a = await t.business('record')
    other = await t.business('quiet')
    member = await t.person('helper')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, member.userId])
    member.cookie = `${member.cookie}; org=${a.id}`
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const send = async (path, part, changes, who = a) => {
  const form = (await t.forms(path, who)).find((f) => f.html.includes(part))
  assert.ok(form, `no form with ${part} on ${path}`)
  return t.submit(form, who, changes)
}
const recorded = () =>
  t.rows('select user_id as "userId", action, detail from activity where workspace_id = $1 order by id', [a.id])
const last = async () => (await recorded()).at(-1)

describe('activity record', { timeout: 200_000 }, () => {
  test('settings changes are recorded with who made them', async () => {
    await send('/app/business', 'name="opens"', { fees: 'Rs 500' })
    assert.deepEqual(await last(), { userId: a.userId, action: 'Changed the business info', detail: '' })
    await send('/app/business', 'name="emailAlerts"', { emailAlerts: null })
    assert.equal((await last()).action, 'Switched email alerts off')
    await send('/app/knowledge', 'value="new"', { kind: 'faq', title: 'Parking', content: 'Free parking' })
    assert.deepEqual(await last(), { userId: a.userId, action: 'Added knowledge', detail: 'Parking' })
    // There is something to publish only after the draft has changed.
    await send(`/app/agents/${a.callerId}?tab=basics`, 'name="section"', { role: 'Front desk' })
    await send(`/app/agents/${a.callerId}?tab=basics`, 'name="note"', {})
    assert.deepEqual(await last(), { userId: a.userId, action: 'Published an AI employee', detail: 'record caller' })
  })

  test('team changes name the person they are about', async () => {
    await send('/app/team', 'name="email"', { email: 'new@example.test', role: 'member' })
    assert.deepEqual(await last(), { userId: a.userId, action: 'Invited someone', detail: 'new@example.test as member' })
    await send('/app/team', `value="${member.userId}"`, { role: 'admin' })
    assert.deepEqual(await last(), { userId: a.userId, action: 'Changed a role', detail: `${member.email} to admin` })
    await t.db.query(`update memberships set role = 'member' where user_id = $1 and workspace_id = $2`, [member.userId, a.id])
  })

  test('a deleted account leaves no address behind', async () => {
    const leaving = await t.person('leaver')
    await t.db.query(`insert into activity (workspace_id, user_id, action, detail) values ($1, $2, 'Joined the team', $3)`, [a.id, leaving.userId, `${leaving.email} as member`])
    const [form] = (await t.forms('/account', leaving)).filter((f) => f.html.includes('name="password"'))
    await t.submit(form, leaving, { password: leaving.password })
    assert.deepEqual(await last(), { userId: null, action: 'Joined the team', detail: 'a deleted account' })
  })

  test('deleting data is recorded without saying whose it was', async () => {
    const call = await t.savedCall(a, { state: 'COMPLETED', contact: 'Ravi', phone: '9876543210' })
    const answer = await t.request(`/api/calls/${call.id}`, { method: 'DELETE', cookie: a.cookie })
    assert.equal(answer.status, 200)
    assert.deepEqual(await last(), { userId: a.userId, action: 'Deleted a call', detail: '' })
  })

  test('saving without changing anything is not recorded', async () => {
    const before = (await recorded()).length
    await send('/app/business', 'name="opens"', {})
    await send('/app/business', 'name="emailAlerts"', {})
    await send('/app/team', `value="${member.userId}"`, {})
    assert.equal((await recorded()).length, before)
  })

  test('a refused change is not recorded', async () => {
    const before = (await recorded()).length
    await send('/app/business', 'name="opens"', { fees: 'Rs 900' }, member).catch(() => {})
    await send('/app/business', 'name="opens"', { opens: '18:00', closes: '09:00' })
    const call = await t.savedCall(a, { state: 'COMPLETED' })
    await t.request(`/api/calls/${call.id}`, { method: 'DELETE', cookie: member.cookie })
    assert.equal((await recorded()).length, before)
  })

  test('owners see it, members and other businesses do not', async () => {
    const mine = (await t.request('/app/activity', { cookie: a.cookie })).text
    assert.match(mine, /Published an AI employee/)
    assert.match(mine, /record/)
    const theirs = (await t.request('/app/activity', { cookie: other.cookie })).text
    assert.doesNotMatch(theirs, /Published an AI employee|Parking/)
    const helper = (await t.request('/app/activity', { cookie: member.cookie })).text
    assert.match(helper, /Only an owner or admin/)
    assert.doesNotMatch(helper, /Parking|new@example/)
    assert.doesNotMatch((await t.request('/app', { cookie: member.cookie })).text, /href="\/app\/activity"/)
  })
})
