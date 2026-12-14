// AI callers: drafts, published versions, pausing and archiving, and which of them answers a call.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import { configFromCaller } from '../../lib/agents/config.ts'
import * as agents from '../../lib/agents/lifecycle.ts'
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

const settings = (greeting = 'Hello.') => configFromCaller({ name: 'Desk', language: 'English', greeting, instructions: 'Be polite', collect: 'Name' })
const agent = (id) => t.one('select * from ai_callers where id = $1', [id])
const versions = (id) => t.rows('select * from agent_versions where agent_id = $1 order by number', [id])
const created = async () => (await agents.createAgent(pool, owner, settings())).id
const published = async () => {
  const id = await created()
  await agents.publish(pool, owner, id, 1, 'first')
  return id
}

describe('versions', { timeout: 120_000 }, () => {
  test('editing changes only the draft until it is published', async () => {
    const id = await published()
    assert.deepEqual(await agents.saveDraft(pool, owner, id, 1, { greeting: 'Changed.' }), { ok: true, revision: 2 })
    assert.equal((await versions(id)).at(-1).config.greeting, 'Hello.')
    assert.equal((await agent(id)).greeting, 'Hello.')
    assert.equal((await agents.publish(pool, owner, id, 2, 'new greeting')).ok, true)
    assert.deepEqual((await versions(id)).map((v) => [v.number, v.config.greeting, v.note]), [[1, 'Hello.', 'first'], [2, 'Changed.', 'new greeting']])
    assert.equal((await agent(id)).greeting, 'Changed.') // the old columns follow what is live
  })

  test('a save or publish made from an old page is refused', async () => {
    const id = await published()
    await agents.saveDraft(pool, owner, id, 1, { greeting: 'Mine.' })
    assert.equal((await agents.saveDraft(pool, owner, id, 1, { greeting: 'Theirs.' })).status, 'stale')
    assert.equal((await agents.publish(pool, owner, id, 1, '')).status, 'stale')
    assert.equal((await agent(id)).draft.greeting, 'Mine.')
  })

  test('settings that are not allowed are not saved, and say which part', async () => {
    const id = await published()
    const refused = await agents.saveDraft(pool, owner, id, 1, { language: 'Klingon' })
    assert.equal(refused.status, 'invalid')
    assert.ok(refused.errors.language)
    assert.equal((await agent(id)).draft_revision, 1)
  })
})

describe('publish, pause and archive', { timeout: 120_000 }, () => {
  test('each step goes where it should', async () => {
    const id = await created()
    const status = async () => (await agent(id)).status
    assert.equal(await status(), 'draft')
    assert.equal((await agents.pause(pool, owner, id)).ok, false)
    await agents.publish(pool, owner, id, 1, '')
    await agents.pause(pool, owner, id)
    assert.equal(await status(), 'paused')
    await agents.publish(pool, owner, id, 1, '') // publishing does not switch a paused one back on
    assert.equal(await status(), 'paused')
    await agents.resume(pool, owner, id)
    assert.equal(await status(), 'published')
    await agents.archive(pool, owner, id)
    assert.equal(await status(), 'archived')
    assert.equal((await agents.publish(pool, owner, id, 1, '')).ok, false)
    await agents.restore(pool, owner, id)
    assert.equal(await status(), 'paused')
  })

  test('one that was never published comes back as a draft', async () => {
    const id = await created()
    await agents.archive(pool, owner, id)
    await agents.restore(pool, owner, id)
    assert.equal((await agent(id)).status, 'draft')
  })

  test('it cannot be archived while it is on a call', async () => {
    const id = await published()
    await t.db.query(`insert into calls (workspace_id, session_id, state, ai_caller_id, contact, phone, direction, status, outcome) values ($1, gen_random_uuid()::text, 'ACTIVE', $2, 'c', '—', 'Inbound', 'In progress', 'o')`, [a.id, id])
    assert.equal((await agents.archive(pool, owner, id)).status, 'busy')
    assert.equal((await agent(id)).status, 'published')
  })
})

describe('who may do it', { timeout: 120_000 }, () => {
  test('a member can change nothing', async () => {
    const id = await published()
    for (const result of [
      await agents.createAgent(pool, member, settings()),
      await agents.saveDraft(pool, member, id, 1, { greeting: 'x' }),
      await agents.publish(pool, member, id, 1, ''),
      await agents.pause(pool, member, id),
      await agents.archive(pool, member, id),
    ])
      assert.equal(result.status, 'forbidden')
    assert.deepEqual([(await agent(id)).status, (await versions(id)).length], ['published', 1])
  })

  test('another business does not find it', async () => {
    const id = await published()
    for (const result of [
      await agents.saveDraft(pool, stranger, id, 1, { greeting: 'x' }),
      await agents.publish(pool, stranger, id, 1, ''),
      await agents.pause(pool, stranger, id),
      await agents.resume(pool, stranger, id),
      await agents.archive(pool, stranger, id),
      await agents.restore(pool, stranger, id),
    ])
      assert.equal(result.status, 'missing')
    assert.equal((await agent(id)).draft.greeting, 'Hello.')
  })
})

describe('which settings answer a call', { timeout: 200_000 }, () => {
  let who, lead
  const offer = (person, body) =>
    t.request('/api/live-call', { method: 'POST', cookie: person.cookie, body: { action: 'offer', sdp: 'x', ...body } })
  const run = async (person, options) => {
    const browser = t.call(person, { hold: 3, ...options })
    const { callId } = await browser.started
    assert.ok(callId, 'the call did not start')
    await browser.left
    return t.finished(callId)
  }
  const own = () => ({ workspaceId: who.id, userId: who.userId, role: 'owner' })

  before(async () => {
    who = await t.business('versions')
    lead = await t.one(`insert into leads (workspace_id, name, phone, consent, interest) values ($1, 'Ravi', '+919000000009', 'Verified', 'braces') returning id`, [who.id])
  })

  test('a call keeps the version it started with', async () => {
    const browser = t.call(who, { hold: 6 })
    const { callId } = await browser.started
    assert.equal(await browser.audio, true)
    await t.publish(who, { instructions: 'Offer the second version.' })
    await browser.left
    const first = await t.finished(callId)
    assert.deepEqual([first.agent_version, first.is_test], ['v1', true])
    assert.ok(t.prompts().at(-1).includes('Be polite') && !t.prompts().at(-1).includes('second version'))
    const second = await run(who)
    assert.equal(second.agent_version, 'v2')
    assert.notEqual(second.agent_version_id, first.agent_version_id)
    assert.ok(t.prompts().at(-1).includes('Offer the second version.'))
  })

  test('a call to a lead is not a test, and is told who it is', async () => {
    const saved = await run(who, { leadId: lead.id })
    assert.equal(saved.is_test, false)
    assert.match(t.prompts().at(-1), /You are calling Ravi back about their enquiry on: braces\./)
  })

  test('the summary asks for the details of the version that was used', async () => {
    await t.publish(who, { fields: [{ key: 'f1', label: 'Preferred doctor', ask: '', required: false }] })
    await run(who)
    await t.waitFor(async () => t.asked().includes('Preferred doctor'), 'the summary to ask for it')
  })

  test('a paused one can be tried but does not call leads', async () => {
    await agents.pause(pool, own(), who.callerId)
    const refused = await offer(who, { callerId: who.callerId, leadId: lead.id })
    assert.equal(refused.status, 409)
    assert.match(refused.json.error, /paused/i)
    assert.equal((await run(who)).is_test, true)
    await agents.resume(pool, own(), who.callerId)
  })

  test('a draft can be tried by an owner, not by a member', async () => {
    const { id } = await agents.createAgent(pool, own(), settings('Draft greeting.'))
    assert.equal((await offer(who, { callerId: id })).status, 409)
    const worker = await t.person('versions-member')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [who.id, worker.userId])
    await t.db.query(`delete from memberships where user_id = $1 and workspace_id <> $2`, [worker.userId, who.id])
    assert.equal((await offer(worker, { callerId: id, use: 'draft' })).status, 403)
    const saved = await run({ ...who, callerId: id }, { use: 'draft' })
    assert.deepEqual([saved.agent_version, saved.agent_version_id, saved.is_test], ['draft', null, true])
    assert.ok(t.spoken().some((line) => line.endsWith('Draft greeting.')))
    assert.equal((await offer(who, { callerId: id, leadId: lead.id, use: 'draft' })).status, 409)
  })

  test('an archived one answers nothing', async () => {
    const { id } = await agents.createAgent(pool, own(), settings())
    await agents.publish(pool, own(), id, 1, '')
    await agents.archive(pool, own(), id)
    assert.equal((await offer(who, { callerId: id })).status, 409)
  })

  test('a shorter maximum length is used', async () => {
    await t.publish(who, { maxCallSeconds: 60 })
    assert.equal((await run(who)).max_seconds, 60)
  })

  test('the one-form editor publishes what it saves', async () => {
    const forms = () => t.forms('/app/agents', who)
    const form = (await forms()).find((f) => f.fields.some(([n, v]) => n === 'id' && v === String(who.callerId)))
    await t.submit(form, who, { greeting: 'From the form.', language: 'English' })
    const live = () => t.one('select v.config, v.number from ai_callers a join agent_versions v on v.id = a.published_version_id where a.id = $1', [who.callerId])
    assert.equal((await live()).config.greeting, 'From the form.')
    assert.equal((await live()).config.maxCallSeconds, 60) // what the form does not show is kept
    const blank = (await forms()).find((f) => f.fields.some(([n, v]) => n === 'id' && v === '0'))
    await t.submit(blank, who, { name: 'Added', greeting: 'Hi.', instructions: 'Be kind', language: 'English' })
    const added = await t.one(`select status, published_version_id from ai_callers where workspace_id = $1 and name = 'Added'`, [who.id])
    assert.equal(added.status, 'published')
    assert.ok(added.published_version_id)
  })
})
