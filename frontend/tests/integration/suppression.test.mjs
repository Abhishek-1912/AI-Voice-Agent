// Do Not Call: kept by phone number, so it survives deleting the lead and re-adding it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as consent from '../../lib/consent.ts'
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
const phone = () => `+9197${String(70000000 + ++n)}`
const said = { method: 'phone_call', wording: 'Yes, call me.', obtainedOn: '2026-01-05' }
const lead = (id) => t.one('select * from leads where id = $1', [id])
const add = async (number, state = { status: 'Verified', evidence: said }, who = owner, stage) =>
  (await consent.addLeads(pool, who, [{ name: 'Asha', phone: number, source: 'Manual entry', stage, ...state }], 'lead_form'))[0]

describe('the list', { timeout: 120_000 }, () => {
  test('the same number in any spelling is one number', () => {
    for (const typed of ['+919876543210', '9876543210', '09876543210', '98765 43210', '919876543210']) assert.equal(dnc.phoneKey(typed), '919876543210', typed)
  })

  test('marking a lead Do Not Contact puts its number on the list, and deleting the lead keeps it there', async () => {
    const number = phone()
    const id = await add(number)
    assert.equal((await dnc.setStage(pool, member, id, 'Do Not Contact')).ok, true)
    assert.equal(await dnc.isSuppressed(pool, a.id, number), true)
    await pool.query('delete from leads where id = $1', [id])
    assert.equal(await dnc.isSuppressed(pool, a.id, number), true)
  })

  test('a number on the list comes back as Do Not Contact when added again', async () => {
    const number = phone()
    await dnc.addNumber(pool, member, number.slice(3), 'Asked by phone')
    const id = await add(number)
    assert.equal((await lead(id)).stage, 'Do Not Contact')
  })

  test('its stage cannot be moved away while the number is on the list', async () => {
    const id = await add(phone())
    await dnc.setStage(pool, member, id, 'Do Not Contact')
    const refused = await dnc.setStage(pool, owner, id, 'Contacted')
    assert.equal(refused.ok, false)
    assert.match(refused.error, /Do Not Call/)
    assert.equal((await lead(id)).stage, 'Do Not Contact')
  })

  test('withdrawing consent adds the number; consent cannot be recorded again until it is removed', async () => {
    const number = phone()
    const id = await add(number)
    await consent.setConsent(pool, member, id, 'withdrawn', said, 'consent_screen')
    assert.equal(await dnc.isSuppressed(pool, a.id, number), true)
    assert.equal((await lead(id)).stage, 'Do Not Contact')
    const again = await consent.setConsent(pool, owner, id, 'granted', said, 'consent_screen')
    assert.equal(again.ok, false)
    assert.match(again.error, /Do Not Call/)
  })

  test('a lead added as Revoked or as Do Not Contact is on the list at once', async () => {
    const one = phone()
    const two = phone()
    await add(one, { status: 'Revoked', evidence: said })
    await add(two, { status: 'Missing' }, owner, 'Do Not Contact')
    assert.equal(await dnc.isSuppressed(pool, a.id, one), true)
    assert.equal(await dnc.isSuppressed(pool, a.id, two), true)
  })

  test('only an owner or admin can take a number off, with a reason, and the history stays', async () => {
    const number = phone()
    await dnc.addNumber(pool, member, number, '')
    const [entry] = await dnc.list(pool, a.id)
    assert.equal((await dnc.remove(pool, member, entry.id, 'wrong number')).ok, false)
    assert.equal((await dnc.remove(pool, owner, entry.id, '   ')).ok, false)
    assert.equal(await dnc.isSuppressed(pool, a.id, number), true)
    assert.equal((await dnc.remove(pool, owner, entry.id, 'typed by mistake')).ok, true)
    assert.equal(await dnc.isSuppressed(pool, a.id, number), false)
    const row = await t.one('select * from suppressions where id = $1', [entry.id])
    assert.deepEqual([row.removed_reason, row.removed_by], ['typed by mistake', a.userId])
  })

  test('each business has its own list', async () => {
    const number = phone()
    await dnc.addNumber(pool, member, number, '')
    assert.equal(await dnc.isSuppressed(pool, b.id, number), false)
    const [entry] = await dnc.list(pool, a.id)
    assert.equal((await dnc.remove(pool, stranger, entry.id, 'not mine')).ok, false)
    assert.ok((await dnc.list(pool, b.id)).every((e) => e.phone !== dnc.phoneKey(number)))
  })

  test('a number that is not a phone number is refused', async () => {
    assert.equal((await dnc.addNumber(pool, owner, 'hello', '')).ok, false)
  })

  test('the upgrade puts numbers already marked Do Not Contact or Revoked on the list', async () => {
    const one = phone()
    const two = phone()
    await pool.query(`insert into leads (workspace_id, name, phone, consent, stage) values ($1, 'x', $2, 'Verified', 'Do Not Contact'), ($1, 'y', $3, 'Revoked', 'New')`, [a.id, one, two.slice(3)])
    const backfill = readFileSync(new URL('../../db/migrations/020_suppression.sql', import.meta.url), 'utf8').split('-- backfill')[1]
    await pool.query(backfill)
    assert.equal(await dnc.isSuppressed(pool, a.id, one), true)
    assert.equal(await dnc.isSuppressed(pool, a.id, two), true)
  })
})

describe('calling', { timeout: 120_000 }, () => {
  test('a number on the list cannot be called, even when the lead looks allowed', async () => {
    const who = await t.business('caller')
    const number = phone()
    const [id] = await consent.addLeads(pool, { workspaceId: who.id, userId: who.userId, role: 'owner' }, [{ name: 'Z', phone: number, source: 'x', status: 'Verified', evidence: said }], 'lead_form')
    await dnc.addNumber(pool, { workspaceId: who.id, userId: who.userId, role: 'owner' }, number, '')
    await pool.query(`update leads set stage = 'New' where id = $1`, [id])
    const answer = await t.request('/api/live-call', { method: 'POST', cookie: who.cookie, body: { action: 'offer', callerId: who.callerId, leadId: id, sdp: 'v=0' } })
    assert.equal(answer.status, 403)
    assert.match(answer.json.error, /Do Not Call/)
  })
})
