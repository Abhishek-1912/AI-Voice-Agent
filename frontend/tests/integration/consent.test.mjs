// Consent evidence: who recorded it, when and how the person agreed, and the words they agreed to.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as consent from '../../lib/consent.ts'
import * as dnc from '../../lib/suppression.ts'
import { APP, start } from './harness.mjs'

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
const phone = () => `+9198${String(70000000 + ++n)}`
const said = { method: 'phone_call', wording: 'Yes, call me about appointments.', obtainedOn: '2026-01-05' }
const row = (over = {}) => ({ name: 'Asha', phone: phone(), source: 'Manual entry', ...over })
const lead = (id) => t.one('select * from leads where id = $1', [id])
const records = (id) => t.rows('select * from consent_records where lead_id = $1 order by id', [id])
const add = async (over, state = { status: 'Verified', evidence: said }, who = owner) =>
  (await consent.addLeads(pool, who, [{ ...row(over), ...state }], 'lead_form'))[0]

describe('recording consent', { timeout: 120_000 }, () => {
  test('a new verified lead keeps who, when, how and what', async () => {
    const id = await add()
    assert.equal((await lead(id)).consent, 'Verified')
    const [r] = await records(id)
    assert.equal(r.status, 'granted')
    assert.equal(r.method, 'phone_call')
    assert.equal(r.wording, said.wording)
    assert.equal(r.obtained_on_text ?? r.obtained_on.toLocaleDateString('sv'), '2026-01-05')
    assert.equal(r.recorded_by, a.userId)
    assert.equal(r.source, 'lead_form')
    assert.equal(r.workspace_id, a.id)
    assert.equal(r.phone, (await lead(id)).phone)
  })

  test('a lead with missing consent has no record, and verified without evidence is refused by the database', async () => {
    const id = await add({}, { status: 'Missing' })
    assert.deepEqual(await records(id), [])
    await assert.rejects(
      pool.query(`insert into consent_records (workspace_id, lead_id, phone, status, method, wording, obtained_on, source) values ($1, $2, '1', 'granted', 'phone_call', '  ', now(), 'x')`, [a.id, id]),
    )
  })

  test('a repeated number adds neither a lead nor a record', async () => {
    const same = phone()
    await add({ phone: same })
    const before = await t.one('select count(*)::int as n from consent_records')
    assert.equal((await consent.addLeads(pool, owner, [{ ...row({ phone: same }), status: 'Verified', evidence: said }], 'lead_form')).length, 0)
    assert.equal((await t.one('select count(*)::int as n from consent_records')).n, before.n)
  })

  test('granting and withdrawing later add to the history and change the lead', async () => {
    const id = await add({}, { status: 'Missing' })
    assert.equal((await consent.setConsent(pool, member, id, 'granted', said, 'consent_screen')).ok, true)
    assert.equal((await lead(id)).consent, 'Verified')
    assert.equal((await consent.setConsent(pool, member, id, 'withdrawn', { method: 'message', wording: '', obtainedOn: '2026-01-06' }, 'consent_screen')).ok, true)
    assert.equal((await lead(id)).consent, 'Revoked')
    assert.deepEqual((await records(id)).map((r) => r.status), ['granted', 'withdrawn'])
    const history = await consent.history(pool, a.id, id)
    assert.deepEqual(history.map((h) => h.status), ['withdrawn', 'granted'])
    assert.equal(history[0].who, 'alpha')
  })

  test('after a withdrawal only an owner or admin can record consent again', async () => {
    const id = await add()
    await consent.setConsent(pool, member, id, 'withdrawn', said, 'consent_screen')
    const refused = await consent.setConsent(pool, member, id, 'granted', said, 'consent_screen')
    assert.equal(refused.ok, false)
    assert.match(refused.error, /owner or admin/i)
    assert.equal((await lead(id)).consent, 'Revoked')
    assert.equal((await records(id)).length, 2)
    // The withdrawal also put the number on Do Not Call, so it has to be taken off first.
    assert.match((await consent.setConsent(pool, owner, id, 'granted', said, 'consent_screen')).error, /Do Not Call/)
    const key = dnc.phoneKey((await lead(id)).phone)
    const entry = (await dnc.list(pool, a.id)).find((e) => e.phone === key)
    assert.equal((await dnc.remove(pool, owner, entry.id, 'they asked to be called again')).ok, true)
    assert.equal((await consent.setConsent(pool, member, id, 'granted', said, 'consent_screen')).ok, false)
    assert.equal((await consent.setConsent(pool, owner, id, 'granted', said, 'consent_screen')).ok, true)
  })

  test('another business can neither change nor read it', async () => {
    const id = await add()
    assert.equal((await consent.setConsent(pool, stranger, id, 'withdrawn', said, 'consent_screen')).ok, false)
    assert.equal((await lead(id)).consent, 'Verified')
    assert.deepEqual(await consent.history(pool, b.id, id), [])
  })

  test('bad evidence changes nothing', async () => {
    const id = await add({}, { status: 'Missing' })
    assert.equal((await consent.setConsent(pool, owner, id, 'granted', { ...said, wording: '' }, 'consent_screen')).ok, false)
    assert.equal((await lead(id)).consent, 'Missing')
    assert.deepEqual(await records(id), [])
  })

  test('deleting the lead removes its records', async () => {
    const id = await add()
    await pool.query('delete from leads where id = $1', [id])
    assert.deepEqual(await records(id), [])
  })
})

describe('consent from a website form', { timeout: 120_000 }, () => {
  let link
  before(async () => (link = `${APP}/api/webhook/leads/${(await t.one('select webhook_key from workspaces where id = $1', [a.id])).webhook_key}`))
  const send = async (body) => (await fetch(link, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()

  test('yes with the words the person saw is verified and recorded', async () => {
    const number = phone().slice(3)
    assert.equal((await send({ name: 'Web', phone: number, consent: 'yes', consent_text: 'I agree to receive a call.' })).added, true)
    const added = await t.one('select * from leads where phone = $1', [`+91${number}`])
    assert.equal(added.consent, 'Verified')
    const [r] = await records(added.id)
    assert.deepEqual([r.method, r.wording, r.source, r.recorded_by], ['website_form', 'I agree to receive a call.', 'webhook', null])
  })

  test('yes without the words is saved as missing, and the answer says why', async () => {
    const number = phone().slice(3)
    const answer = await send({ name: 'Web', phone: number, consent: 'yes' })
    assert.equal(answer.added, true)
    assert.match(answer.note, /consent_text/)
    const added = await t.one('select * from leads where phone = $1', [`+91${number}`])
    assert.equal(added.consent, 'Missing')
    assert.deepEqual(await records(added.id), [])
  })
})
