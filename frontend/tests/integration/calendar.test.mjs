// The private calendar link: a calendar app reads the appointments from it.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { APP, start } from './harness.mjs'

let t, a, member
before(
  async () => {
    t = await start()
    a = await t.business('cal')
    member = await t.person('watcher3')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, member.userId])
    member.cookie = `${member.cookie}; org=${a.id}`
    const add = (name, when, status = 'Requested') =>
      t.db.query(`insert into appointments (workspace_id, name, phone, starts_at, status) values ($1, $2, '+919876543210', now() + $3::interval, $4)`, [a.id, name, when, status])
    await add('Anil Coming', '2 days', 'Confirmed')
    await add('Bina Recent', '-10 days')
    await add('Chitra Old', '-60 days')
    await add('Deepa Cancelled', '3 days', 'Cancelled')
    const b = await t.business('other')
    await t.db.query(`insert into appointments (workspace_id, name, starts_at) values ($1, 'Esha Elsewhere', now() + interval '1 day')`, [b.id])
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const forms = (who) => t.forms('/app/appointments', who)
const press = async (label, who = a) => {
  const form = (await forms(a)).find((f) => f.html.includes(label))
  assert.ok(form, `no button ${label}`)
  return t.submit(form, who, {})
}
const key = async () => (await t.one('select calendar_key from workspaces where id = $1', [a.id])).calendar_key
const feed = async (k) => {
  const response = await fetch(`${APP}/api/calendar/${k}`)
  return { status: response.status, type: response.headers.get('content-type'), text: await response.text() }
}

describe('calendar link', { timeout: 200_000 }, () => {
  let first
  test('there is no link until an owner makes one', async () => {
    assert.equal(await key(), null)
    await press('Make a calendar link')
    first = await key()
    assert.match(first, /^[0-9a-f]{32}$/)
    assert.ok((await t.request('/app/appointments', { cookie: a.cookie })).text.includes(`/api/calendar/${first}`))
  })

  test('the link lists this business’s recent and coming appointments, without signing in', async () => {
    const response = await feed(first)
    assert.equal(response.status, 200)
    assert.match(response.type, /^text\/calendar/)
    assert.match(response.text, /X-WR-CALNAME:Biz cal/)
    assert.match(response.text, /SUMMARY:Anil Coming/)
    assert.match(response.text, /SUMMARY:Bina Recent/)
    assert.match(response.text, /\+919876543210/)
    assert.doesNotMatch(response.text, /Chitra|Deepa|Esha/)
  })

  test('an appointment without a number has no phone line', async () => {
    await t.db.query(`insert into appointments (workspace_id, name, starts_at) values ($1, 'Farah Walkin', now() + interval '4 days')`, [a.id])
    assert.doesNotMatch((await feed(first)).text, /Phone: —/)
  })

  test('a member sees neither the link nor the buttons, and cannot press them', async () => {
    const page = (await t.request('/app/appointments', { cookie: member.cookie })).text
    assert.ok(!page.includes(first))
    assert.match((await press('New link', member)).text, /Only an owner or admin/)
    assert.equal(await key(), first)
  })

  test('a new link stops the old one', async () => {
    await press('New link')
    const second = await key()
    assert.notEqual(second, first)
    assert.equal((await feed(first)).status, 404)
    assert.equal((await feed(second)).status, 200)
  })

  test('turning it off stops the link, and a wrong link finds nothing', async () => {
    const current = await key()
    await press('Turn off')
    assert.equal(await key(), null)
    assert.equal((await feed(current)).status, 404)
    assert.equal((await feed('0'.repeat(32))).status, 404)
    assert.equal((await feed('nonsense')).status, 404)
    const activity = await t.rows('select action from activity where workspace_id = $1', [a.id])
    assert.ok(activity.some((r) => r.action === 'Made a new calendar link'))
    assert.ok(activity.some((r) => r.action === 'Turned off the calendar link'))
  })

  test('a business waiting to be deleted shows nothing', async () => {
    await press('Make a calendar link')
    const current = await key()
    await t.db.query(`update workspaces set deletion_requested_at = now() where id = $1`, [a.id])
    assert.equal((await feed(current)).status, 404)
  })
})
