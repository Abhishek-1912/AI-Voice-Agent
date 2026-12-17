// Campaigns in TEST MODE: the whole list is worked through under the calling rules, and no phone ever rings.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as campaigns from '../../lib/campaigns.ts'
import * as consent from '../../lib/consent.ts'
import * as outbound from '../../lib/outbound.ts'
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

/** Noon and late evening in India. */
const noon = new Date('2026-12-17T06:30:00Z')
const night = new Date('2026-12-17T17:30:00Z')
const later = (date, hours) => new Date(date.getTime() + hours * 3_600_000)

let n = 0
const said = { method: 'phone_call', wording: 'Yes, call me.', obtainedOn: '2026-01-05' }
const add = async (actor, agreed = true) => {
  const phone = `+9196${String(60000000 + ++n)}`
  const row = { name: `Lead ${n}`, phone, source: 'Manual entry', ...(agreed ? { status: 'Verified', evidence: said } : { status: 'Missing' }) }
  const [id] = await consent.addLeads(pool, actor, [row], 'lead_form')
  return { id, phone }
}
const business = async (tag) => {
  const who = await t.business(tag)
  return { ...who, actor: { workspaceId: who.id, userId: who.userId, role: 'owner' } }
}
const make = async (who, leads, change = {}) => {
  const made = await campaigns.create(pool, who.actor, { name: 'Diwali offer', agentId: who.callerId, leadIds: leads.map((l) => l.id), maxTries: 2, ...change })
  assert.equal(made.ok, true, made.error)
  return made.id
}
const running = async (who, leads, change) => {
  const id = await make(who, leads, change)
  assert.deepEqual(await campaigns.change(pool, who.actor, id, 'start'), { ok: true })
  return id
}
const read = (who, id) => campaigns.detail(pool, who.id, id)
const contact = async (who, id, lead) => (await read(who, id)).contacts.find((c) => c.leadId === lead.id)
const says = (result) => () => result
/** Runs the dialer until it has nothing more to do at this time. */
const drain = async (now, pick) => {
  while (await campaigns.advance(pool, now, pick));
}
const stopAll = () => pool.query(`update campaigns set status = 'Stopped'`)

describe('making a campaign', { timeout: 120_000 }, () => {
  test('people without consent or on the list are kept out, with the reason', async () => {
    const who = await business('make')
    const good = await add(who.actor)
    const unsure = await add(who.actor, false)
    const listed = await add(who.actor)
    await dnc.addNumber(pool, who.actor, listed.phone, '')
    const id = await make(who, [good, unsure, listed])
    assert.equal((await contact(who, id, good)).status, 'Waiting')
    assert.match((await contact(who, id, unsure)).note, /consent/i)
    assert.equal((await contact(who, id, unsure)).status, 'Skipped')
    assert.equal((await contact(who, id, listed)).status, 'Skipped')
    assert.equal((await read(who, id)).status, 'Draft')
  })

  test('it needs a name, a published AI employee of this business and leads of this business', async () => {
    const who = await business('needs')
    const other = await business('foreign')
    const mine = await add(who.actor)
    const theirs = await add(other.actor)
    const input = { name: 'Offer', agentId: who.callerId, leadIds: [mine.id], maxTries: 2 }
    for (const change of [{ name: ' ' }, { agentId: other.callerId }, { leadIds: [theirs.id] }, { leadIds: [] }, { maxTries: 4 }])
      assert.equal((await campaigns.create(pool, who.actor, { ...input, ...change })).ok, false, JSON.stringify(change))
    const mixed = await make(who, [mine, theirs])
    assert.deepEqual((await read(who, mixed)).contacts.map((c) => c.leadId), [mine.id])
  })

  test('a member may look but not make or start one', async () => {
    const who = await business('member')
    const lead = await add(who.actor)
    const member = { ...who.actor, role: 'member' }
    assert.equal((await campaigns.create(pool, member, { name: 'x', agentId: who.callerId, leadIds: [lead.id], maxTries: 1 })).ok, false)
    const id = await make(who, [lead])
    assert.equal((await campaigns.change(pool, member, id, 'start')).ok, false)
  })

  test('another business cannot see or start it', async () => {
    const who = await business('private')
    const other = await business('nosy')
    const id = await make(who, [await add(who.actor)])
    assert.equal(await campaigns.detail(pool, other.id, id), null)
    assert.equal((await campaigns.change(pool, other.actor, id, 'start')).ok, false)
    assert.deepEqual(await campaigns.list(pool, other.id), [])
  })
})

describe('the TEST MODE dialer', { timeout: 120_000 }, () => {
  test('one answered call finishes the contact and the campaign, and nothing real happens', async () => {
    await stopAll()
    const who = await business('answered')
    const lead = await add(who.actor)
    const id = await running(who, [lead])
    const before = await t.one('select (select count(*) from calls)::int as calls, (select count(*) from wallet_entries)::int as money, (select count(*) from outbound_attempts)::int as real')
    await drain(noon, says('Interested'))
    const done = await contact(who, id, lead)
    assert.deepEqual([done.status, done.result, done.tries], ['Answered', 'Interested', 1])
    assert.equal((await read(who, id)).status, 'Completed')
    assert.deepEqual(await t.one('select (select count(*) from calls)::int as calls, (select count(*) from wallet_entries)::int as money, (select count(*) from outbound_attempts)::int as real'), before)
  })

  test('outside calling hours nothing is dialled', async () => {
    await stopAll()
    const who = await business('night')
    const lead = await add(who.actor)
    const id = await running(who, [lead])
    await drain(night, says('Interested'))
    assert.equal((await contact(who, id, lead)).tries, 0)
    assert.equal((await read(who, id)).status, 'Running')
  })

  test('no answer is tried again only when the limits allow, then given up', async () => {
    await stopAll()
    const who = await business('retry')
    const lead = await add(who.actor)
    const id = await running(who, [lead])
    await drain(noon, says('No answer'))
    await drain(later(noon, 2), says('No answer'))
    let now = await contact(who, id, lead)
    assert.deepEqual([now.status, now.tries], ['Waiting', 1], 'one call a day is the limit')
    await drain(later(noon, 24), says('Busy'))
    now = await contact(who, id, lead)
    assert.deepEqual([now.status, now.tries], ['Busy', 2])
    assert.equal((await read(who, id)).status, 'Completed')
  })

  test('the daily limit is per number, over every campaign', async () => {
    await stopAll()
    const who = await business('twice')
    const lead = await add(who.actor)
    await running(who, [lead])
    const second = await running(who, [lead], { name: 'Second' })
    await drain(noon, says('Interested'))
    assert.equal((await contact(who, second, lead)).tries, 0)
  })

  test('someone who asks to stop after the campaign was made is not dialled', async () => {
    await stopAll()
    const who = await business('late')
    const lead = await add(who.actor)
    const id = await running(who, [lead])
    await dnc.addNumber(pool, who.actor, lead.phone, '')
    await drain(noon, says('Interested'))
    const now = await contact(who, id, lead)
    assert.deepEqual([now.status, now.tries], ['Skipped', 0])
    assert.equal((await read(who, id)).status, 'Completed')
  })

  test('paused and stopped campaigns do not move, and a stopped one stays stopped', async () => {
    await stopAll()
    const who = await business('pause')
    const lead = await add(who.actor)
    const id = await running(who, [lead])
    await campaigns.change(pool, who.actor, id, 'pause')
    await drain(noon, says('Interested'))
    assert.equal((await contact(who, id, lead)).tries, 0)
    await campaigns.change(pool, who.actor, id, 'stop')
    assert.equal((await campaigns.change(pool, who.actor, id, 'start')).ok, false)
  })

  test('a paused business dials nothing', async () => {
    await stopAll()
    const who = await business('blocked')
    const lead = await add(who.actor)
    const id = await running(who, [lead])
    await pool.query('update workspaces set blocked_at = now() where id = $1', [who.id])
    await drain(noon, says('Interested'))
    assert.equal((await contact(who, id, lead)).tries, 0)
    assert.equal((await campaigns.change(pool, who.actor, id, 'start')).ok, false)
  })

  test('two dialers at once do not dial the same person twice', async () => {
    await stopAll()
    const who = await business('race')
    const lead = await add(who.actor)
    await running(who, [lead])
    await Promise.all([1, 2, 3, 4].map(() => campaigns.advance(pool, noon, says('No answer'))))
    assert.equal(Number((await t.one('select count(*) as n from campaign_attempts where workspace_id = $1', [who.id])).n), 1)
  })

  test('the made-up result is one of the allowed ones', async () => {
    await stopAll()
    const who = await business('random')
    const lead = await add(who.actor)
    const id = await running(who, [lead], { maxTries: 1 })
    await drain(noon)
    const now = await contact(who, id, lead)
    assert.ok(['Answered', 'No answer', 'Busy'].includes(now.status), now.status)
  })
})

describe('the pages', { timeout: 120_000 }, () => {
  test('a campaign is made, started and shown as TEST MODE', async () => {
    await stopAll()
    const who = await business('screen')
    const lead = await add(who.actor)
    const create = (await t.forms('/app/campaigns', who)).find((f) => f.html.includes('name="agentId"'))
    const sent = await t.submit(create, who, { name: 'Festival', [`lead-${lead.id}`]: 'on' })
    assert.equal(sent.status, 303)
    assert.match(sent.location, /\/app\/campaigns\/\d+$/)
    const page = sent.location.slice(sent.location.indexOf('/app'))
    const [first] = await t.forms(page, who).then((all) => all.filter((f) => f.fields.some(([k, v]) => k === 'do' && v === 'start')))
    await t.submit(first, who)
    const shown = (await t.request(page, { cookie: who.cookie })).text
    assert.match(shown, /TEST MODE/)
    assert.match(shown, /No phone rings/)
    assert.match(shown, /Running/)
    assert.match((await t.request('/app/campaigns', { cookie: who.cookie })).text, /Festival/)
  })

  test('another business gets "not found" for it', async () => {
    const who = await business('owned')
    const other = await business('peek')
    const id = await make(who, [await add(who.actor)])
    assert.equal((await t.request(`/app/campaigns/${id}`, { cookie: other.cookie })).status, 404)
  })
})

describe('calls at once, calling days and holidays', { timeout: 120_000 }, () => {
  const leadsFor = async (who, count) => Promise.all(Array.from({ length: count }, () => add(who.actor)))

  test('a campaign makes as many calls at a time as it was set to, and one by default', async () => {
    await stopAll() // so that only this test's campaign is running
    const who = await business('atonce')
    const id = await running(who, await leadsFor(who, 5), { atOnce: 3 })
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 3)
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 2)
    assert.equal((await read(who, id)).status, 'Completed')
    assert.equal((await read(who, id)).atOnce, 3)

    const slow = await running(who, await leadsFor(who, 3))
    assert.equal((await read(who, slow)).atOnce, 1)
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 1)
    await stopAll()
  })

  test('calls at once must be a whole number from 1 to 5', async () => {
    const who = await business('atonce-limits')
    const [lead] = await leadsFor(who, 1)
    for (const atOnce of [0, 6, 2.5, -1, NaN]) {
      const refused = await campaigns.create(pool, who.actor, { name: 'x', agentId: who.callerId, leadIds: [lead.id], maxTries: 1, atOnce })
      assert.equal(refused.ok, false, String(atOnce))
      assert.match(refused.error, /1 to 5/)
    }
    assert.equal((await campaigns.create(pool, who.actor, { name: 'ok', agentId: who.callerId, leadIds: [lead.id], maxTries: 1, atOnce: 5 })).ok, true)
  })

  test('nobody is called on a day the business does not call on', async () => {
    await stopAll() // so that only this test's campaign is running
    const who = await business('closed-day')
    const [lead] = await leadsFor(who, 1)
    const id = await running(who, [lead])
    await pool.query('update workspaces set call_closed_days = $2 where id = $1', [who.id, 1 << 3]) // 17 December 2026 is a Thursday
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 0)
    assert.equal((await contact(who, id, lead)).status, 'Waiting')
    assert.equal(await campaigns.advance(pool, later(noon, 24), says('Interested')), 1) // Friday
    await stopAll()
  })

  test('nobody is called on a holiday the business listed', async () => {
    await stopAll() // so that only this test's campaign is running
    const who = await business('holiday')
    const [lead] = await leadsFor(who, 1)
    const id = await running(who, [lead])
    await pool.query('update workspaces set call_holidays = $2 where id = $1', [who.id, ['2026-12-17']])
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 0)
    assert.equal((await contact(who, id, lead)).status, 'Waiting')
    assert.equal(await campaigns.advance(pool, later(noon, 24), says('Interested')), 1)
    await stopAll()
  })

  test('only an owner or admin can save days and holidays, and bad ones are refused', async () => {
    const who = await business('save-days')
    const rules = { from: 600, to: 1140, perDay: 1, perWeek: 3, closedDays: 1 << 6, holidays: ['2027-01-26', '2026-12-25', '2026-12-25'] }
    assert.deepEqual(await outbound.saveSettings(pool, { workspaceId: who.id, role: 'owner' }, rules), { ok: true })
    const saved = await outbound.settingsFor(pool, who.id)
    assert.equal(saved.closedDays, 64)
    assert.deepEqual(saved.holidays, ['2026-12-25', '2027-01-26']) // sorted, with the repeat dropped
    assert.equal((await outbound.saveSettings(pool, { workspaceId: who.id, role: 'member' }, { ...rules, closedDays: 0 })).ok, false)
    assert.equal((await outbound.settingsFor(pool, who.id)).closedDays, 64)
    for (const bad of [{ closedDays: 127 }, { holidays: ['2026-02-30'] }]) {
      const refused = await outbound.saveSettings(pool, { workspaceId: who.id, role: 'owner' }, { ...rules, ...bad })
      assert.equal(refused.ok, false, JSON.stringify(bad))
    }
    assert.equal((await outbound.settingsFor(pool, who.id)).closedDays, 64)
  })

  test('another business is not affected by these days', async () => {
    await stopAll() // so that only this test's campaign is running
    const a = await business('days-a')
    const b = await business('days-b')
    await pool.query('update workspaces set call_closed_days = 126 where id = $1', [a.id])
    const [lead] = await leadsFor(b, 1)
    await running(b, [lead])
    assert.equal(await campaigns.advance(pool, noon, says('Interested')), 1)
    await stopAll()
  })
})
