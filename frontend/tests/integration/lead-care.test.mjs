// Editing a lead, its history, notes and follow-up tasks.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as consent from '../../lib/consent.ts'
import * as results from '../../lib/call-results.ts'
import * as care from '../../lib/lead-care.ts'
import * as dnc from '../../lib/suppression.ts'
import { start } from './harness.mjs'

let t, pool, a, b, owner, member, stranger
before(
  async () => {
    t = await start()
    pool = new pg.Pool({ connectionString: t.databaseUrl })
    pool.on('error', () => {})
    a = await t.business('alpha')
    b = await t.business('beta')
    owner = { workspaceId: a.id, userId: a.userId, role: 'owner' }
    member = { ...owner, role: 'member' }
    stranger = { workspaceId: b.id, userId: b.userId, role: 'owner' }
  },
  { timeout: 120_000 },
)
after(async () => {
  await pool.end()
  await t.stop()
})

let n = 0
const phone = () => `+9197${String(60000000 + ++n)}`
const said = { method: 'phone_call', wording: 'Yes, call me.', obtainedOn: '2026-01-05' }
const lead = (id) => t.one('select * from leads where id = $1', [id])
const add = async (number = phone()) =>
  (await consent.addLeads(pool, owner, [{ name: 'Asha', phone: number, source: 'Manual entry', status: 'Verified', evidence: said }], 'lead_form'))[0]
const form = async (id, change = {}) => {
  const l = await lead(id)
  return { name: l.name, phone: l.phone, interest: l.interest ?? '', budget: l.budget ?? '', owner: l.owner, ...change }
}

describe('editing a lead', { timeout: 120_000 }, () => {
  test('a member can change the details, and history says what changed', async () => {
    const id = await add()
    assert.deepEqual(await care.editLead(pool, member, id, await form(id, { name: 'Asha Rao', budget: '50 lakh' })), { ok: true })
    assert.equal((await lead(id)).name, 'Asha Rao')
    assert.equal((await lead(id)).consent, 'Verified')
    const [first] = await care.timeline(pool, a.id, id)
    assert.equal(first.kind, 'edited')
    assert.match(first.text, /name, budget/)
  })

  test('saving without a change writes no history', async () => {
    const id = await add()
    const before = (await care.timeline(pool, a.id, id)).length
    await care.editLead(pool, member, id, await form(id))
    assert.equal((await care.timeline(pool, a.id, id)).length, before)
  })

  test('a new phone number has no consent until it is recorded', async () => {
    const id = await add()
    await care.editLead(pool, member, id, await form(id, { phone: phone() }))
    assert.equal((await lead(id)).consent, 'Missing')
  })

  test('someone who asked to stop stays blocked on the new number', async () => {
    const id = await add()
    await dnc.setStage(pool, member, id, 'Do Not Contact')
    const next = phone()
    await care.editLead(pool, member, id, await form(id, { phone: next }))
    assert.equal(await dnc.isSuppressed(pool, a.id, next), true)
    assert.equal((await lead(id)).stage, 'Do Not Contact')
  })

  test('a new number that is on the list makes the lead Do Not Contact', async () => {
    const id = await add()
    const listed = phone()
    await dnc.addNumber(pool, member, listed, '')
    await care.editLead(pool, member, id, await form(id, { phone: listed }))
    assert.equal((await lead(id)).stage, 'Do Not Contact')
  })

  test('a number another lead has is refused, as is an empty name', async () => {
    const taken = phone()
    await add(taken)
    const id = await add()
    assert.match((await care.editLead(pool, member, id, await form(id, { phone: taken }))).error, /already/)
    assert.equal((await care.editLead(pool, member, id, await form(id, { name: ' ' }))).ok, false)
    assert.equal((await care.editLead(pool, member, id, await form(id, { phone: '12' }))).ok, false)
  })

  test('another business can neither change it nor read its history', async () => {
    const id = await add()
    assert.equal((await care.editLead(pool, stranger, id, await form(id, { name: 'x' }))).ok, false)
    assert.equal((await care.addNote(pool, stranger, id, 'x')).ok, false)
    assert.equal((await care.addTask(pool, stranger, id, 'x', '2030-01-01')).ok, false)
    assert.deepEqual(await care.timeline(pool, b.id, id), [])
    assert.equal((await lead(id)).name, 'Asha')
  })
})

describe('notes and follow-up tasks', { timeout: 120_000 }, () => {
  test('a note shows in history with card numbers hidden', async () => {
    const id = await add()
    await care.addNote(pool, member, id, 'Paid with 4111 1111 1111 1111')
    const [note] = await care.timeline(pool, a.id, id)
    assert.equal(note.kind, 'note')
    assert.doesNotMatch(note.text, /4111 1111/)
  })

  test('a task is open until done, and only its own business can finish it', async () => {
    const id = await add()
    assert.equal((await care.addTask(pool, member, id, 'Send the price list', '2030-03-01')).ok, true)
    const [task] = (await care.openTasks(pool, a.id)).filter((x) => x.leadId === id)
    assert.equal(task.dueOn, '2030-03-01')
    assert.equal((await care.setTaskDone(pool, stranger, task.id)).ok, false)
    assert.equal((await care.setTaskDone(pool, member, task.id)).ok, true)
    assert.equal((await care.openTasks(pool, a.id)).some((x) => x.leadId === id), false)
    assert.deepEqual(await care.openTasks(pool, b.id), [])
  })

  test('a task needs words and a real date', async () => {
    const id = await add()
    assert.equal((await care.addTask(pool, member, id, '', '2030-01-01')).ok, false)
    assert.equal((await care.addTask(pool, member, id, 'x', '2030-02-31')).ok, false)
  })

  test('deleting the lead removes its history and tasks', async () => {
    const id = await add()
    await care.addNote(pool, member, id, 'x')
    await care.addTask(pool, member, id, 'x', '2030-01-01')
    await pool.query('delete from leads where id = $1', [id])
    for (const table of ['lead_events', 'lead_tasks']) assert.equal((await t.one(`select count(*)::int as n from ${table} where lead_id = $1`, [id])).n, 0, table)
  })
})

describe('call results', { timeout: 120_000 }, () => {
  test('a call gets a result from the list, only in its own business', async () => {
    const { id } = await t.one(
      `insert into calls (workspace_id, contact, phone, direction, language, duration_sec, status, outcome) values ($1, 'A', '1', 'Inbound', 'English', 1, 'Completed', 'x') returning id`,
      [a.id],
    )
    const code = async () => (await t.one('select outcome_code from calls where id = $1', [id])).outcome_code
    assert.equal((await results.setResult(pool, a.id, id, 'Call back')).ok, true)
    assert.equal(await code(), 'Call back')
    assert.equal((await results.setResult(pool, b.id, id, 'Booked')).ok, false)
    assert.equal((await results.setResult(pool, a.id, id, 'Made up')).ok, false)
    assert.equal(await code(), 'Call back')
    assert.equal((await results.setResult(pool, a.id, id, '')).ok, true)
    assert.equal(await code(), null)
  })
})
