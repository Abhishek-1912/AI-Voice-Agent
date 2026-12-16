// Workflow rules: reminders before appointments and a morning summary, emailed to the owners.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, member
before(
  async () => {
    t = await start({ AUTOMATION_POLL_MS: '300', SUMMARY_HOUR: '0' })
    a = await t.business('flow')
    member = await t.person('watcher')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, member.userId])
    member.cookie = `${member.cookie}; org=${a.id}`
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const send = async (changes, who = a) => {
  const form = (await t.forms('/app/workflows', who)).find((f) => f.html.includes('name="reminderHours"'))
  assert.ok(form, 'no rules form on /app/workflows')
  return t.submit(form, who, changes)
}
const mails = (start) => t.mail().filter((m) => m.subject.startsWith(start))
const rules = () => t.one('select reminder_hours, morning_summary from workspaces where id = $1', [a.id])
/** Appointments at a time counted from now, booked a day ago unless said otherwise. */
const book = (name, minutes, { status = 'Confirmed', booked = '1 day' } = {}) =>
  t.db.query(
    `insert into appointments (workspace_id, name, phone, starts_at, status, created_at)
     values ($1, $2, '+919876543210', now() + make_interval(mins => $3), $4, now() - $5::interval)`,
    [a.id, name, minutes, status, booked],
  )
const quiet = (ms = 1500) => new Promise((resolve) => setTimeout(resolve, ms))

describe('workflow rules', { timeout: 200_000 }, () => {
  test('both rules are off until an owner turns them on', async () => {
    assert.deepEqual(await rules(), { reminder_hours: null, morning_summary: false })
    await book('Early Bird', 30)
    await quiet()
    assert.equal(mails('Appointment reminder').length, 0)
    await t.db.query(`delete from appointments where workspace_id = $1`, [a.id])
  })

  test('a reminder is emailed once, for an appointment that is coming up', async () => {
    await send({ reminderHours: '2' })
    assert.deepEqual(await rules(), { reminder_hours: 2, morning_summary: false })
    await book('Anil Due', 90)
    await book('Bina Later', 300)
    await book('Chitra Cancelled', 100, { status: 'Cancelled' })
    await book('Deepa Late Booking', 110, { booked: '5 minutes' })
    await t.waitFor(async () => mails('Appointment reminder').length >= 1, 'the reminder', 20_000)
    await quiet(2000)
    assert.equal(mails('Appointment reminder').length, 1)
    const [mail] = mails('Appointment reminder')
    assert.equal(mail.to, a.email)
    assert.equal(mail.subject, 'Appointment reminder: Biz flow')
    assert.match(mail.text, /Anil Due/)
    assert.match(mail.text, /\/app\/appointments/)
    assert.doesNotMatch(mail.text, /9876543210|Bina|Chitra|Deepa/)
  })

  test('changing the rules is recorded, and saving the same rules is not', async () => {
    const count = async () => (await t.rows(`select 1 from activity where workspace_id = $1 and action = 'Changed the workflow rules'`, [a.id])).length
    assert.equal(await count(), 1)
    await send({ reminderHours: '2' })
    assert.equal(await count(), 1)
  })

  test('with the reminder off, nothing is sent', async () => {
    await send({ reminderHours: '' })
    assert.equal((await rules()).reminder_hours, null)
    const before = mails('Appointment reminder').length
    await book('Esha Off', 45)
    await quiet()
    assert.equal(mails('Appointment reminder').length, before)
  })

  test('the morning summary waits for the next morning, then comes once', async () => {
    await send({ reminderHours: '', morningSummary: 'on' })
    await quiet()
    assert.equal(mails('Today at').length, 0, 'it must not be sent the moment it is switched on')
    await t.db.query(`delete from appointments where workspace_id = $1`, [a.id])
    await t.db.query(
      `insert into appointments (workspace_id, name, phone, starts_at, status)
       values ($1, 'Farid Today', '+919876543211', (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '23 hours 59 minutes') at time zone 'Asia/Kolkata', 'Confirmed')`,
      [a.id],
    )
    await t.savedCall(a, { state: 'COMPLETED', started: new Date(Date.now() - 24 * 3600_000) })
    // A test call from yesterday is not counted.
    const tried = await t.savedCall(a, { state: 'COMPLETED', started: new Date(Date.now() - 24 * 3600_000) })
    await t.db.query('update calls set is_test = true where id = $1', [tried.id])
    await t.db.query(`update workspaces set summary_sent_on = current_date - 3 where id = $1`, [a.id])
    await t.waitFor(async () => mails('Today at').length >= 1, 'the summary', 20_000)
    await quiet(2000)
    assert.equal(mails('Today at').length, 1)
    const [mail] = mails('Today at')
    assert.equal(mail.to, a.email)
    assert.equal(mail.subject, 'Today at Biz flow')
    assert.match(mail.text, /Farid Today/)
    assert.match(mail.text, /11:59 pm/)
    assert.match(mail.text, /Calls yesterday: 1/)
    assert.doesNotMatch(mail.text, /9876543211|Ravi/)
  })

  test('a member cannot change the rules, and a wrong value is refused', async () => {
    const refused = await send({ reminderHours: '1' }, member)
    assert.match(refused.text, /Only an owner or admin/)
    assert.equal((await rules()).reminder_hours, null)
    assert.match((await send({ reminderHours: '5' })).text, /Choose/)
    assert.equal((await rules()).reminder_hours, null)
  })

  test('a business waiting to be deleted gets nothing', async () => {
    await t.db.query(`update workspaces set reminder_hours = 2, deletion_requested_at = now() where id = $1`, [a.id])
    const before = mails('Appointment reminder').length
    await book('Gita Deleted', 20)
    await quiet()
    assert.equal(mails('Appointment reminder').length, before)
  })
})
