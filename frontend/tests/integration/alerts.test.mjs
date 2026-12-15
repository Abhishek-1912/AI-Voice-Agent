// The email an owner gets when a call books an appointment or finds a qualified lead.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a
before(
  async () => {
    t = await start()
    a = await t.business('alerts')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const alerts = () => t.mail().filter((m) => m.subject.startsWith('New '))
const send = async (path, part, changes) => {
  const form = (await t.forms(path, a)).find((f) => f.html.includes(part))
  assert.ok(form, `no form with ${part} on ${path}`)
  return t.submit(form, a, changes)
}
const report = async (changes = {}, row) => {
  const call = row ?? (await t.savedCall(a))
  assert.equal((await t.report(t.endedEvent(a, call, changes))).status, 200)
  await t.finished(call.id)
  return call
}
/** Waits until no email is still waiting to be sent. */
const sent = () => t.waitFor(async () => !(await t.rows(`select 1 from jobs where status in ('queued', 'running')`)).length, 'the jobs', 30_000)

describe('email alerts', { timeout: 200_000 }, () => {
  test('a call with nothing to act on sends nothing', async () => {
    await report()
    await sent()
    assert.equal(alerts().length, 0)
  })

  test('a booking emails the owner once, with no words from the call', async () => {
    const call = await report({ slot: '2027-04-02T11:30:00.000Z' })
    await sent()
    await report({ slot: '2027-04-02T11:30:00.000Z' }, call)
    await sent()
    assert.equal(alerts().length, 1)
    const [mail] = alerts()
    assert.equal(mail.to, a.email)
    assert.equal(mail.subject, 'New appointment: Biz alerts')
    assert.match(mail.text, /Appointment: 2 Apr 2027, 5:00 pm/)
    assert.match(mail.text, /\/app\/appointments/)
    assert.doesNotMatch(mail.text + mail.subject, /Ravi|asked for a visit/i)
  })

  test('a qualified lead emails the owner', async () => {
    await send(`/app/agents/${a.callerId}?tab=capabilities`, 'name="section"', {
      booking: 'on',
      qualification: 'on',
      'q0-label': 'Name',
      'q0-required': 'on',
    })
    await send(`/app/agents/${a.callerId}?tab=basics`, 'name="note"', {})
    const { id: version } = await t.one('select id from agent_versions where agent_id = $1 order by number desc limit 1', [a.callerId])
    const row = await t.savedCall(a)
    await t.db.query('update calls set agent_version_id = $2 where id = $1', [row.id, version])
    await report({}, row)
    await sent()
    assert.equal(alerts().length, 2)
    assert.equal(alerts().at(-1).subject, 'New qualified lead: Biz alerts')
  })

  test('a booking is emailed even when no summary can be made', async () => {
    t.failSummaries(true)
    await report({ slot: '2027-04-09T11:30:00.000Z' })
    await sent()
    t.failSummaries(false)
    assert.equal(alerts().length, 3)
  })

  test('the owner can switch the emails off', async () => {
    await send('/app/business', 'name="emailAlerts"', { emailAlerts: null })
    assert.equal((await t.one('select email_alerts from workspaces where id = $1', [a.id])).email_alerts, false)
    await report({ slot: '2027-05-02T11:30:00.000Z' })
    await sent()
    assert.equal(alerts().length, 3)
  })
})
