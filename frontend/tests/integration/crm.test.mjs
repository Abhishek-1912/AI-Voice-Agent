// CRM links in TEST MODE (Zoho and HubSpot): the field matching, and what would be sent. Nothing is ever sent.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as consent from '../../lib/consent.ts'
import * as crm from '../../lib/crm.ts'
import { start } from './harness.mjs'

let t, pool
before(
  async () => {
    t = await start()
    pool = new pg.Pool({ connectionString: t.databaseUrl })
    pool.on('error', () => {})
  },
  { timeout: 120_000 },
)
after(async () => {
  await pool.end()
  await t.stop()
})

let n = 0
const said = { method: 'phone_call', wording: 'Yes.', obtainedOn: '2026-01-05' }
const business = async (tag) => {
  const who = await t.business(tag)
  return { ...who, actor: { workspaceId: who.id, userId: who.userId, role: 'owner' } }
}
const add = async (actor, change = {}) => {
  const row = { name: `Asha ${++n}`, phone: `+9194${String(60000000 + n)}`, source: 'Website', interest: 'a villa', budget: '80 lakh', status: 'Verified', evidence: said, ...change }
  return (await consent.addLeads(pool, actor, [row], 'lead_form'))[0]
}
const lead = { name: 'Asha', phone: '+919400000001', interest: 'a villa', budget: '80 lakh', stage: 'New', source: 'Website' }

describe('what would be sent', () => {
  test('Zoho and HubSpot each get the shape they expect, with the standard field names', () => {
    assert.deepEqual(crm.payloadFor('zoho', crm.standardMap('zoho'), lead), {
      data: [{ Last_Name: 'Asha', Phone: '+919400000001', Description: 'a villa', Budget: '80 lakh', Lead_Status: 'New', Lead_Source: 'Website' }],
    })
    assert.deepEqual(crm.payloadFor('hubspot', crm.standardMap('hubspot'), lead), {
      properties: { firstname: 'Asha', phone: '+919400000001', message: 'a villa', budget: '80 lakh', hs_lead_status: 'NEW', lifecyclestage: 'lead' },
    })
  })

  test('a field left unmatched is not sent, and empty values are left out', () => {
    const map = { ...crm.standardMap('zoho'), budget: '', interest: 'Notes' }
    const sent = crm.payloadFor('zoho', map, { ...lead, source: '' }).data[0]
    assert.deepEqual(Object.keys(sent).sort(), ['Last_Name', 'Lead_Status', 'Notes', 'Phone'])
  })
})

describe('connecting', { timeout: 120_000 }, () => {
  test('an owner connects and changes the matching; blank boxes use the standard names', async () => {
    const who = await business('connect')
    const done = await crm.connect(pool, who.actor, { provider: 'zoho', map: { budget: 'Budget_Range', interest: '' } })
    assert.deepEqual(done, { ok: true })
    const now = await crm.connection(pool, who.id)
    assert.equal(now.provider, 'zoho')
    assert.equal(now.map.budget, 'Budget_Range')
    assert.equal(now.map.name, 'Last_Name')
    assert.equal(now.map.interest, 'Description')
    await crm.connect(pool, who.actor, { provider: 'hubspot', map: {} })
    assert.equal((await crm.connection(pool, who.id)).provider, 'hubspot')
    assert.deepEqual(await crm.disconnect(pool, who.actor), { ok: true })
    assert.equal(await crm.connection(pool, who.id), null)
  })

  test('only known CRMs and plain field names are accepted', async () => {
    const who = await business('bad')
    for (const input of [{ provider: 'salesforce', map: {} }, { provider: 'zoho', map: { name: 'Last Name!' } }, { provider: 'zoho', map: { phone: 'x'.repeat(61) } }, { provider: 'zoho', map: { colour: 'Color' } }])
      assert.equal((await crm.connect(pool, who.actor, input)).ok, false, JSON.stringify(input).slice(0, 50))
    assert.equal(await crm.connection(pool, who.id), null)
  })

  test('a member cannot connect, disconnect or send; another business sees nothing', async () => {
    const who = await business('rights')
    const other = await business('other')
    const member = { ...who.actor, role: 'member' }
    assert.equal((await crm.connect(pool, member, { provider: 'zoho', map: {} })).ok, false)
    await crm.connect(pool, who.actor, { provider: 'zoho', map: {} })
    assert.equal((await crm.disconnect(pool, member)).ok, false)
    assert.equal((await crm.syncNew(pool, member)).ok, false)
    assert.equal(await crm.connection(pool, other.id), null)
  })
})

describe('sending in TEST MODE', { timeout: 120_000 }, () => {
  test('new leads are written to the log as tests, once each, and nothing is sent', async () => {
    const who = await business('sync')
    const one = await add(who.actor)
    const two = await add(who.actor, { name: 'Ravi' })
    assert.equal((await crm.syncNew(pool, who.actor)).ok, false, 'not connected yet')
    await crm.connect(pool, who.actor, { provider: 'hubspot', map: {} })
    const first = await crm.syncNew(pool, who.actor)
    assert.deepEqual([first.ok, first.added], [true, 2])
    const again = await crm.syncNew(pool, who.actor)
    assert.equal(again.added, 0)
    const log = await crm.logOf(pool, who.id)
    assert.deepEqual(log.map((l) => l.status), ['Test', 'Test'])
    assert.ok([one, two].every((id) => log.some((l) => l.leadId === id)))
    assert.equal(crm.LIVE_ENABLED, false)
    const sample = log.find((l) => l.leadId === two).payload.properties
    assert.equal(sample.firstname, 'Ravi')
  })

  test('a lead added later is picked up, and one connection never sees another business’s leads', async () => {
    const who = await business('later')
    const other = await business('foreign')
    await crm.connect(pool, who.actor, { provider: 'zoho', map: {} })
    await crm.connect(pool, other.actor, { provider: 'zoho', map: {} })
    await add(other.actor)
    await crm.syncNew(pool, who.actor)
    const mine = await add(who.actor)
    assert.equal((await crm.syncNew(pool, who.actor)).added, 1)
    assert.deepEqual((await crm.logOf(pool, who.id)).map((l) => l.leadId), [mine])
  })

  test('nothing about a call or a conversation can be in what is sent', async () => {
    const who = await business('words')
    const id = await add(who.actor)
    await t.savedCall(who, { contact: 'Secret Caller', state: 'COMPLETED' })
    await crm.connect(pool, who.actor, { provider: 'zoho', map: {} })
    await crm.syncNew(pool, who.actor)
    const text = JSON.stringify((await crm.logOf(pool, who.id)).find((l) => l.leadId === id).payload)
    assert.ok(!/transcript|summary|recording|Secret Caller/i.test(text))
  })

  test('two clicks together record a lead only once, and deleting a lead deletes its log', async () => {
    const who = await business('race')
    const id = await add(who.actor)
    await crm.connect(pool, who.actor, { provider: 'zoho', map: {} })
    await Promise.all([crm.syncNew(pool, who.actor), crm.syncNew(pool, who.actor), crm.syncNew(pool, who.actor)])
    assert.equal(Number((await t.one('select count(*) as n from crm_sync_log where workspace_id = $1', [who.id])).n), 1)
    await pool.query('delete from leads where id = $1', [id])
    assert.equal(Number((await t.one('select count(*) as n from crm_sync_log where workspace_id = $1', [who.id])).n), 0)
  })
})

describe('the page', { timeout: 120_000 }, () => {
  test('connect, send and read the test log on the CRM page', async () => {
    const who = await business('screen')
    await add(who.actor)
    const connect = (await t.forms('/app/crm', who)).find((f) => f.html.includes('name="provider"'))
    await t.submit(connect, who, { provider: 'hubspot' })
    const page = (await t.request('/app/crm', { cookie: who.cookie })).text
    assert.match(page, /TEST MODE/)
    assert.match(page, /HubSpot/)
    const send = (await t.forms('/app/crm', who)).find((f) => f.fields.some(([k, v]) => k === 'do' && v === 'sync'))
    await t.submit(send, who)
    assert.match((await t.request('/app/crm', { cookie: who.cookie })).text, /Test, not sent/)
  })
})
