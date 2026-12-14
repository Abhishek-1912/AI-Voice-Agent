// Small things that confused people.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { start } from './harness.mjs'

let t, a
before(
  async () => {
    t = await start()
    a = await t.business('tidy')
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const page = async (path) => (await t.request(path, { cookie: a.cookie })).text
const send = async (path, part, changes) => {
  const form = (await t.forms(path, a)).find((f) => f.html.includes(part))
  assert.ok(form, `no form with ${part} on ${path}`)
  return t.submit(form, a, changes)
}

test('the calls filter shows an employee by the name they have now', async () => {
  await t.db.query(
    `insert into calls (workspace_id, session_id, state, ai_caller_id, contact, phone, direction, agent, status, outcome)
     values ($1, $2, 'COMPLETED', $3, 'x', '—', 'Inbound', 'Old name', 'Completed', 'x')`,
    [a.id, randomUUID(), a.callerId],
  )
  await t.db.query('update ai_callers set name = $2 where id = $1', [a.callerId, 'New name'])
  const shown = await page('/app/calls')
  assert.match(shown, new RegExp(`<option value="${a.callerId}">New name</option>`))
  // The call itself still says who answered it at the time.
  assert.match(shown, /Old name/)
})

test('a passed test case says so when the settings have changed since', { timeout: 120_000 }, async () => {
  const tab = `/app/agents/${a.callerId}?tab=test`
  await send(tab, 'value="save-case"', { name: 'Fees', 't0-say': 'What are your fees?', 't0-expect': 'fees' })
  await send(tab, 'value="run-case"')
  assert.match(await page(tab), />Passed</)
  assert.doesNotMatch(await page(tab), /changed since/)
  await t.db.query(`update workspaces set fees = 'Changed: 900' where id = $1`, [a.id])
  const shown = await page(tab)
  assert.match(shown, /changed since/)
  assert.doesNotMatch(shown, />Passed</)
})

test('a new business is told to fill in its details, and a live employee can be tried from its header', async () => {
  await t.db.query(`update workspaces set fees = '', address = '', info = '' where id = $1`, [a.id])
  const step = async () => (await page('/app')).match(/aria-label="(Done|To do)"(?:(?!<\/li>).)*?Add your business info/)?.[1]
  assert.equal(await step(), 'To do')
  await t.db.query(`update workspaces set fees = '300' where id = $1`, [a.id])
  assert.equal(await step(), 'Done')
  assert.match(await page(`/app/agents/${a.callerId}`), new RegExp(`href="/app/agents/${a.callerId}\\?tab=test[^"]*">Test it<`))
})
