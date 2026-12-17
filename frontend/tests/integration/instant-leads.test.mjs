// Calling a new lead right away, in TEST MODE: a lead from the enquiry link joins the business's "New leads" campaign,
// which keeps to the consent, Do Not Call and calling rules. No phone ever rings.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as campaigns from '../../lib/campaigns.ts'
import * as instant from '../../lib/instant-leads.ts'
import * as dnc from '../../lib/suppression.ts'
import { start } from './harness.mjs'

let t, pool
before(
  async () => {
    // The website's own dialer is kept quiet, so only the test moves a campaign.
    t = await start({ CAMPAIGN_POLL_MS: '3600000' })
    pool = new pg.Pool({ connectionString: t.databaseUrl })
    pool.on('error', () => {})
  },
  { timeout: 120_000 },
)
after(async () => {
  await pool.end()
  await t.stop()
})

/** Noon and late evening in India, on a Thursday. */
const noon = new Date('2026-12-17T06:30:00Z')
const night = new Date('2026-12-17T17:30:00Z')
const says = (result) => () => result
const stopAll = () => pool.query(`update campaigns set status = 'Stopped' where not is_instant`)

let phone = 9876510000
const business = async (tag) => {
  const who = await t.business(tag)
  const actor = { workspaceId: who.id, userId: who.userId, role: 'owner' }
  const { webhook_key: key } = await t.one('select webhook_key from workspaces where id = $1', [who.id])
  return { ...who, actor, link: `/api/webhook/leads/${key}` }
}
/** A person fills in the business's website form. `agreed` sends the words they agreed to. */
const enquire = async (who, { agreed = true, number = String(++phone) } = {}) => {
  const body = { name: `Person ${number}`, phone: number, ...(agreed ? { consent: 'yes', consent_text: 'I agree to be called about my enquiry.' } : {}) }
  const answer = await t.request(who.link, { method: 'POST', body })
  assert.equal(answer.status, 201, answer.text)
  return (await t.one('select id from leads where workspace_id = $1 and phone = $2', [who.id, `+91${number}`])).id
}
const newLeads = async (who) => t.one('select id, status, agent_id as "agentId" from campaigns where workspace_id = $1 and is_instant', [who.id])
const contact = (campaign, lead) => t.one('select status, result, note from campaign_contacts where campaign_id = $1 and lead_id = $2', [campaign, lead])
const turnOn = async (who) => assert.deepEqual(await instant.setInstantAgent(pool, who.actor, who.callerId), { ok: true })

describe('calling new leads right away', { timeout: 180_000 }, () => {
  test('a lead who agreed is dialled in the test campaign, and no real call is recorded', async () => {
    await stopAll()
    const who = await business('instant-yes')
    await turnOn(who)
    const lead = await enquire(who)
    const campaign = await newLeads(who)
    assert.equal(campaign.status, 'Running')
    assert.equal(campaign.agentId, who.callerId)
    assert.equal((await contact(campaign.id, lead)).status, 'Waiting')
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 1)
    assert.deepEqual(await contact(campaign.id, lead), { status: 'Answered', result: 'Interested', note: '' })
    assert.equal((await t.one('select count(*)::int as n from calls where workspace_id = $1', [who.id])).n, 0)
  })

  test('a lead without consent is kept out, with the reason', async () => {
    await stopAll()
    const who = await business('instant-noconsent')
    await turnOn(who)
    const lead = await enquire(who, { agreed: false })
    const campaign = await newLeads(who)
    const row = await contact(campaign.id, lead)
    assert.equal(row.status, 'Skipped')
    assert.match(row.note, /consent/i)
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 0)
  })

  test('a number on the Do Not Call list is never dialled', async () => {
    await stopAll()
    const who = await business('instant-dnc')
    await turnOn(who)
    const number = String(++phone)
    await dnc.addNumber(pool, who.actor, `+91${number}`, '')
    const lead = await enquire(who, { number })
    const row = await contact((await newLeads(who)).id, lead)
    assert.equal(row.status, 'Skipped')
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 0)
  })

  test('calling hours are kept: nobody is dialled at night', async () => {
    await stopAll()
    const who = await business('instant-night')
    await turnOn(who)
    const lead = await enquire(who)
    assert.equal(await campaigns.advance(pool, night, says('Interested')), 0)
    assert.equal((await contact((await newLeads(who)).id, lead)).status, 'Waiting')
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 1)
  })

  test('with the setting off nothing is queued', async () => {
    const who = await business('instant-off')
    await enquire(who)
    assert.equal(await t.one('select id from campaigns where workspace_id = $1 and is_instant', [who.id]), undefined)
  })

  test('only a published AI employee of this business can be chosen, by an owner or admin', async () => {
    const who = await business('instant-choose')
    const other = await business('instant-other')
    const refused = await instant.setInstantAgent(pool, who.actor, other.callerId)
    assert.equal(refused.ok, false)
    assert.match(refused.error, /published AI employee/)
    assert.equal((await instant.setInstantAgent(pool, { ...who.actor, role: 'member' }, who.callerId)).ok, false)
    assert.equal((await instant.setInstantAgent(pool, who.actor, 999999)).ok, false)
    assert.equal((await t.one('select instant_agent_id as a from workspaces where id = $1', [who.id])).a, null)
    await turnOn(who)
    assert.deepEqual(await instant.instantStatus(pool, who.id), { agentId: who.callerId, agentName: (await t.one('select name from ai_callers where id = $1', [who.callerId])).name })
  })

  test('turning it off pauses the campaign and later leads are not queued', async () => {
    await stopAll()
    const who = await business('instant-off-again')
    await turnOn(who)
    const first = await enquire(who)
    assert.deepEqual(await instant.setInstantAgent(pool, who.actor, null), { ok: true })
    assert.equal((await newLeads(who)).status, 'Paused')
    const second = await enquire(who)
    assert.equal(await t.one('select 1 from campaign_contacts where lead_id = $1', [second]), undefined)
    assert.equal((await contact((await newLeads(who)).id, first)).status, 'Waiting')
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 0) // paused
  })

  test('a finished campaign starts again when the next lead arrives', async () => {
    await stopAll()
    const who = await business('instant-again')
    await turnOn(who)
    await enquire(who)
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 1)
    assert.equal((await newLeads(who)).status, 'Completed')
    const next = await enquire(who)
    assert.equal((await newLeads(who)).status, 'Running')
    assert.equal(await campaigns.advance(pool, noon, says('Call back')), 1)
    assert.equal((await contact((await newLeads(who)).id, next)).result, 'Call back')
  })

  test('another business is not touched, and one New leads campaign is kept for each', async () => {
    await stopAll()
    const a = await business('instant-a')
    const b = await business('instant-b')
    await turnOn(a)
    await enquire(a)
    await enquire(a)
    await enquire(b)
    assert.equal((await t.one('select count(*)::int as n from campaigns where workspace_id = $1 and is_instant', [a.id])).n, 1)
    assert.equal((await t.one('select count(*)::int as n from campaign_contacts where workspace_id = $1', [a.id])).n, 2)
    assert.equal(await t.one('select 1 from campaigns where workspace_id = $1 and is_instant', [b.id]), undefined)
    assert.equal((await t.one('select count(*)::int as n from campaign_contacts where workspace_id = $1', [b.id])).n, 0)
  })
})
