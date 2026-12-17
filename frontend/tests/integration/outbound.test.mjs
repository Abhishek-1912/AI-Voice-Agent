// The server-side gate every outbound phone call must pass. No phone company is connected, and it is off.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as consent from '../../lib/consent.ts'
import * as outbound from '../../lib/outbound.ts'
import * as dnc from '../../lib/suppression.ts'
import { start } from './harness.mjs'

let t, pool, a, b, owner
before(
  async () => {
    t = await start()
    pool = new pg.Pool({ connectionString: t.databaseUrl })
    pool.on('error', () => {})
    a = await t.business('alpha')
    b = await t.business('beta')
    owner = { workspaceId: a.id, userId: a.userId, role: 'owner' }
  },
  { timeout: 120_000 },
)
after(async () => {
  await pool.end()
  await t.stop()
})

let n = 0
const said = { method: 'phone_call', wording: 'Yes, call me.', obtainedOn: '2026-01-05' }
const noon = new Date('2026-12-16T12:00:00+05:30')
const days = (count) => new Date(noon.getTime() + count * 86_400_000)
const newLead = async (state = { status: 'Verified', evidence: said }) =>
  (await consent.addLeads(pool, owner, [{ name: 'L', phone: `+9196${70000000 + ++n}`, source: 'x', ...state }], 'lead_form'))[0]
const reserve = (leadId, now = noon, options = { enabled: true }, workspaceId = a.id) => outbound.reserve(pool, workspaceId, leadId, now, options)
const attempts = async () => (await t.one('select count(*)::int as n from outbound_attempts')).n

describe('the gate', { timeout: 120_000 }, () => {
  test('outbound calling is off: even a perfect lead is refused and nothing is counted', async () => {
    const id = await newLead()
    const before = await attempts()
    const answer = await outbound.reserve(pool, a.id, id, noon)
    assert.equal(answer.ok, false)
    assert.match(answer.error, /not switched on/)
    assert.equal(await attempts(), before)
  })

  test('consent with proof, the list, the stage and the hours are all checked', async () => {
    assert.match((await reserve(await newLead({ status: 'Missing' }))).error, /consent/i)
    const unproven = (await t.one(`insert into leads (workspace_id, name, phone, consent) values ($1, 'Old', '+919600000001', 'Verified') returning id`, [a.id])).id
    assert.match((await reserve(unproven)).error, /proof/i)
    const listed = await newLead()
    await dnc.addNumber(pool, owner, (await t.one('select phone from leads where id = $1', [listed])).phone, '')
    assert.match((await reserve(listed)).error, /Do Not Call/)
    assert.match((await reserve(await newLead(), new Date('2026-12-16T21:30:00+05:30'))).error, /between/)
  })

  test('one call a day and three in seven days, counted by number even if the lead is added again', async () => {
    const id = await newLead()
    const { phone } = await t.one('select phone from leads where id = $1', [id])
    assert.equal((await reserve(id)).ok, true)
    assert.match((await reserve(id)).error, /today/)
    await pool.query('delete from leads where id = $1', [id])
    const [again] = await consent.addLeads(pool, owner, [{ name: 'L', phone, source: 'x', status: 'Verified', evidence: said }], 'lead_form')
    assert.match((await reserve(again)).error, /today/)
    assert.equal((await reserve(again, days(1))).ok, true)
    assert.equal((await reserve(again, days(2))).ok, true)
    assert.match((await reserve(again, days(3))).error, /7 days/)
    assert.equal((await reserve(again, days(8))).ok, true)
  })

  test('two requests at the same moment cannot both get through', async () => {
    const id = await newLead()
    const answers = await Promise.all([reserve(id), reserve(id), reserve(id)])
    assert.equal(answers.filter((r) => r.ok).length, 1)
  })

  test('a business only reaches its own leads', async () => {
    const id = await newLead()
    assert.match((await reserve(id, noon, { enabled: true }, b.id)).error, /not found/i)
  })

  test('only an owner or admin changes the rules, and they cannot be widened past the ceiling', async () => {
    const rules = { from: 660, to: 900, perDay: 1, perWeek: 2 }
    assert.equal((await outbound.saveSettings(pool, { ...owner, role: 'member' }, rules)).ok, false)
    assert.equal((await outbound.saveSettings(pool, owner, { ...rules, from: 60 })).ok, false)
    assert.equal((await outbound.saveSettings(pool, owner, rules)).ok, true)
    // Nobody chose days or holidays, so every day is open.
    assert.deepEqual(await outbound.settingsFor(pool, a.id), { ...rules, closedDays: 0, holidays: [] })
    assert.match((await reserve(await newLead(), new Date('2026-12-16T10:30:00+05:30'))).error, /between 11:00 AM and 3:00 PM/)
    await assert.rejects(pool.query('update workspaces set call_from_min = 0 where id = $1', [a.id]))
  })
})
