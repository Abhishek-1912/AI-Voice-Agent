// What an AI employee can be taught and do: knowledge, lead questions, handoff, channels and copies.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { FRONTEND, start } from './harness.mjs'

let t, a, b, member
before(
  async () => {
    t = await start()
    a = await t.business('skills')
    b = await t.business('rival')
    member = await t.person('skills-member')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, member.userId])
    await t.db.query(`delete from memberships where user_id = $1 and workspace_id <> $2`, [member.userId, a.id])
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const agent = (id) => t.one('select * from ai_callers where id = $1', [id])
const versions = (id) => t.rows('select * from agent_versions where agent_id = $1 order by number', [id])
const open = (path, who = a) => t.request(path, { cookie: who.cookie })
const formOn = async (path, who, ...parts) => {
  const found = (await t.forms(path, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${path}`)
  return found
}
const send = async (path, part, changes = {}, who = a) => t.submit(await formOn(path, who, part), who, changes)
const tab = (name, id = a.callerId) => `/app/agents/${id}?tab=${name}`
const publish = async (id = a.callerId) => send(tab('basics', id), 'name="note"')
const test_call = async (who, options = {}) => {
  const call = t.call(who, { hold: 2, ...options })
  const { callId, status } = await call.started
  assert.ok(callId, `no call: ${status}`)
  await call.left
  return t.finished(callId)
}

describe('knowledge', { timeout: 200_000 }, () => {
  const items = () => t.rows('select * from knowledge_items where workspace_id = $1 order by id', [a.id])
  const add = (values, who = a) => send('/app/knowledge', 'value="new"', values, who)
  let parking

  test('an owner adds notes and answers to the library', async () => {
    await add({ kind: 'note', title: 'Parking', content: 'Free parking behind the building.' })
    await add({ kind: 'faq', title: 'Do you take cards?', content: 'Yes, all cards.' })
    const saved = await items()
    assert.deepEqual(saved.map((i) => [i.kind, i.title]), [['note', 'Parking'], ['faq', 'Do you take cards?']])
    parking = saved[0].id
    assert.match((await open('/app/knowledge')).text, /Free parking behind the building\./)
  })

  test('a ticked item is frozen into the version and heard on a call', async () => {
    await send(tab('knowledge'), 'name="section"', { [`k${parking}`]: 'on' })
    assert.match((await open(tab('knowledge'))).text, /Unpublished changes/)
    // A draft test call already hears it.
    await test_call(a, { use: 'draft' })
    assert.match(t.prompts().at(-1), /Parking: Free parking behind the building\./)
    await publish()
    const [, second] = await versions(a.callerId)
    assert.deepEqual(second.config.knowledge, [{ title: 'Parking', content: 'Free parking behind the building.' }])
    assert.deepEqual(second.config.knowledgeIds, [parking])
    await test_call(a)
    assert.match(t.prompts().at(-1), /Free parking behind the building\./)
  })

  test('editing an item changes no version until the employee is published again', async () => {
    await send('/app/knowledge', `name="id" value="${parking}"`, { content: 'Parking is on the street.' })
    assert.equal((await versions(a.callerId)).at(-1).config.knowledge[0].content, 'Free parking behind the building.')
    assert.match((await open(tab('knowledge'))).text, /Unpublished changes/)
    await test_call(a)
    assert.match(t.prompts().at(-1), /Free parking behind the building\./)
    await publish()
    assert.equal((await versions(a.callerId)).at(-1).config.knowledge[0].content, 'Parking is on the street.')
  })

  test('more than 6,000 characters on one employee are refused', async () => {
    await add({ kind: 'note', title: 'x', content: 'y'.repeat(3000) })
    await add({ kind: 'note', title: 'z', content: 'y'.repeat(3000) })
    const [one, two] = (await items()).slice(-2)
    const before = (await agent(a.callerId)).draft
    const answer = await send(tab('knowledge'), 'name="section"', { [`k${one.id}`]: 'on', [`k${two.id}`]: 'on' })
    assert.match(answer.text, /6000 characters/)
    assert.deepEqual((await agent(a.callerId)).draft, before)
  })

  test('a library item that has grown too long stops publishing, not other changes', async () => {
    await add({ kind: 'note', title: 'Long', content: 'y'.repeat(2000) })
    const { id } = (await items()).at(-1)
    await send(tab('knowledge'), 'name="section"', { [`k${parking}`]: 'on', [`k${id}`]: 'on' })
    await send('/app/knowledge', `name="id" value="${parking}"`, { content: 'z'.repeat(4000) })
    const role = await send(tab('basics'), 'name="description"', { role: 'Still editable' })
    assert.doesNotMatch(role.text, /characters in total/)
    assert.equal((await agent(a.callerId)).draft.role, 'Still editable')
    assert.match((await send(tab('basics'), 'name="note"')).text, /6000 characters/)
    assert.match((await open(tab('knowledge'))).text, /Too long to publish/)
    await send('/app/knowledge', `name="id" value="${parking}"`, { content: 'Parking is on the street.' })
    await send(tab('knowledge'), 'name="section"', { [`k${id}`]: null })
  })

  test("another business's item and a member's change are refused", async () => {
    await add({ kind: 'note', title: 'Secret', content: 'Rival prices.' }, b)
    const { id: theirs } = await t.one('select id from knowledge_items where workspace_id = $1', [b.id])
    const answer = await send(tab('knowledge'), 'name="section"', { [`k${theirs}`]: 'on' })
    assert.match(answer.text, /knowledge item was not found/i)
    assert.ok(!(await agent(a.callerId)).draft.knowledgeIds.includes(theirs))
    // Changing or deleting it by its number does nothing either.
    await send('/app/knowledge', `name="id" value="${parking}"`, { id: String(theirs), title: 'Taken', org: String(a.id) })
    assert.equal((await t.one('select title from knowledge_items where id = $1', [theirs])).title, 'Secret')
    const shown = await formOn('/app/knowledge', a, 'value="new"')
    await t.submit(shown, member, { kind: 'note', title: 'By member', content: 'no' })
    assert.ok(!(await items()).some((i) => i.title === 'By member'))
    assert.doesNotMatch((await open('/app/knowledge', member)).text, /value="new"/)
  })

  test('a deleted item drops out of the draft and stays in the published version', async () => {
    await t.submit(await formOn('/app/knowledge', a, 'value="delete"', `name="id" value="${parking}"`), a)
    assert.equal((await items()).some((i) => i.id === parking), false)
    assert.equal((await versions(a.callerId)).at(-1).config.knowledge.length, 1)
    await publish()
    assert.deepEqual((await versions(a.callerId)).at(-1).config.knowledge, [])
  })
})

describe('lead questions and qualification', { timeout: 200_000 }, () => {
  const question = (n, label, required = false, ask = '') => ({
    [`q${n}-key`]: `f${n + 1}`, [`q${n}-label`]: label, [`q${n}-ask`]: ask, [`q${n}-required`]: required ? 'on' : null,
  })
  const save = (changes) => send(tab('capabilities'), 'name="section"', changes)
  let phones = 9000000002
  const lead = (name, stage = 'New') =>
    t.one(`insert into leads (workspace_id, name, phone, consent, stage) values ($1, $2, $3, 'Verified', $4) returning id`, [a.id, name, `+91${phones++}`, stage])
  const stageOf = async (id) => (await t.one('select stage from leads where id = $1', [id])).stage

  test('questions are saved with how to ask them and whether they are needed', async () => {
    await save({ booking: null, qualification: 'on', ...question(0, 'Name', true, 'May I have your name?') })
    const { draft } = await agent(a.callerId)
    assert.deepEqual(draft.capabilities, { booking: false, qualification: true })
    assert.deepEqual(draft.fields, [{ key: 'f1', label: 'Name', ask: 'May I have your name?', required: true }])
    await publish()
  })

  test('qualification needs a question that is required', async () => {
    const answer = await save({ qualification: 'on', ...question(0, 'Name', false) })
    assert.match(answer.text, /at least one question as required/)
    assert.equal((await agent(a.callerId)).draft.fields[0].required, true)
  })

  test('a lead who answers every required question is marked and moved to Qualified', async () => {
    const { id } = await lead('Asha')
    const call = await test_call(a, { leadId: id })
    assert.equal(call.qualified, true)
    assert.equal(await stageOf(id), 'Qualified')
    assert.equal(t.asked().at(-1), 'Name')
    const page = (await open('/app/calls')).text
    assert.match(page, />Qualified</)
    assert.match(page, /All AI employees/)
  })

  test('a lead further along, or one who must not be contacted, is not moved', async () => {
    const won = await lead('Bala', 'Won')
    await test_call(a, { leadId: won.id })
    assert.equal(await stageOf(won.id), 'Won')
    const { id } = await lead('Chitra')
    const call = t.call(a, { hold: 2, leadId: id })
    const { callId } = await call.started
    await t.db.query(`update leads set stage = 'Do Not Contact' where id = $1`, [id])
    await call.left
    assert.equal((await t.finished(callId)).qualified, true)
    assert.equal(await stageOf(id), 'Do Not Contact')
  })

  test('a required answer that was not given leaves the lead where it was', async () => {
    await save({ ...question(1, 'City, or area', true) })
    await publish()
    const { id } = await lead('Devi')
    const call = await test_call(a, { leadId: id })
    assert.equal(call.qualified, false)
    assert.equal(await stageOf(id), 'New')
    assert.equal(t.asked().at(-1), 'Name; City, or area')
  })

  test('a question repeated back without its punctuation is still answered', async () => {
    writeFileSync(path.join(t.data, 'answered'), 'name=Ravi\ncity or area=Guntur')
    const { id } = await lead('Esha')
    const call = await test_call(a, { leadId: id })
    rmSync(path.join(t.data, 'answered'))
    assert.equal(call.qualified, true)
  })

  test('a question with only the way to ask it is not dropped without a word', async () => {
    const answer = await save({ 'q2-label': '', 'q2-ask': 'Which class?' })
    assert.match(answer.text, /Write what to find out/)
  })

  test('without qualification nothing is said about it', async () => {
    await save({ booking: 'on', qualification: null })
    await publish()
    assert.equal((await test_call(a)).qualified, null)
  })

  test('a removed question is gone', async () => {
    await save({ 'q1-label': '' })
    assert.deepEqual((await agent(a.callerId)).draft.fields.map((f) => f.label), ['Name'])
  })
})

describe('handing a call to a person', { timeout: 200_000 }, () => {
  const MESSAGE = 'Our team will call you shortly.'
  const save = (changes) => send(tab('handoff'), 'name="section"', changes)
  const callerSays = (words) => writeFileSync(path.join(t.data, 'caller-says'), words)
  const told = () => t.mail().filter((m) => m.subject.startsWith('Call back requested'))
  const mailed = async (count) => {
    for (let i = 0; i < 100 && told().length < count; i++) await new Promise((r) => setTimeout(r, 100))
    assert.equal(told().length, count)
    return told().at(-1)
  }

  test('switching it on needs to say when', async () => {
    const answer = await save({ enabled: 'on', onRequest: null, topics: '' })
    assert.match(answer.text, /when to hand/)
  })

  test('a caller who asks for a person is told what was written, and the owner is emailed once', async () => {
    await save({ enabled: 'on', onRequest: 'on', topics: 'refund', message: MESSAGE, notify: '' })
    await publish()
    callerSays('I want to talk to a person about Zebra')
    const call = await test_call(a, { hold: 5 })
    assert.equal(call.handoff_reason, 'asked for a person')
    assert.ok(call.handoff_at)
    assert.ok(t.spoken().includes(MESSAGE))
    const mail = await mailed(1)
    assert.equal(mail.to, a.email)
    assert.match(mail.text, /asked for a person/)
    assert.doesNotMatch(mail.text + mail.subject, /Zebra|talk to/)
    assert.match((await open('/app/calls')).text, /Call back requested: asked for a person/)
  })

  test('a chosen member is told instead, and the owners once that person has left', async () => {
    const second = await t.person('skills-desk')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, second.userId])
    await save({ notify: second.userId })
    await publish()
    callerSays('I want a refund')
    assert.equal((await test_call(a, { hold: 5 })).handoff_reason, 'topic: refund')
    assert.equal((await mailed(2)).to, second.email)
    await t.db.query('delete from memberships where workspace_id = $1 and user_id = $2', [a.id, second.userId])
    await test_call(a, { hold: 5 })
    assert.equal((await mailed(3)).to, a.email)
  })

  test('retrying failed jobs does not leave a call waiting for a summary it already has', async () => {
    const { id } = await t.one(`select id from calls where workspace_id = $1 and handoff_reason <> '' order by id desc limit 1`, [a.id])
    await t.db.query(`update jobs set status = 'failed' where kind = 'handoff_mail' and call_id = $1`, [id])
    execFileSync('node', ['scripts/retry-failed-jobs.mjs'], { cwd: FRONTEND, env: { ...process.env, DATABASE_URL: t.databaseUrl }, stdio: 'pipe' })
    assert.equal((await t.one('select processing from calls where id = $1', [id])).processing, 'done')
  })

  test('a person outside the business cannot be chosen', async () => {
    const answer = await save({ notify: b.userId })
    assert.match(answer.text, /not in your team/)
    assert.notEqual((await agent(a.callerId)).draft.handoff.notifyUserId, b.userId)
  })
})

describe('channels and copies', { timeout: 200_000 }, () => {
  const create = async (name) => {
    const answer = await t.submit(await formOn('/app/agents/new?template=general', a, 'name="template"'), a, { name, role: '', language: 'English' })
    return Number(answer.location.match(/\/app\/agents\/(\d+)/)[1])
  }
  const channels = () => t.rows('select channel, agent_id from agent_channels where workspace_id = $1', [a.id])
  let desk

  test('the employee chosen for browser calls comes first on a lead, and choosing another replaces it', async () => {
    desk = await create('Second desk')
    await publish(desk)
    await send(tab('channels'), 'name="channel"')
    await send(tab('channels', desk), 'name="channel"')
    assert.deepEqual(await channels(), [{ channel: 'browser', agent_id: desk }])
    const { id } = await t.one(`insert into leads (workspace_id, name, phone, consent) values ($1, 'Ela', '+919000000999', 'Verified') returning id`, [a.id])
    const chosen = async () =>
      (await open(`/app/leads/${id}/call`)).text.match(/<a\b[^>]*aria-current="true"[^>]*>/)?.[0].match(/caller=(\d+)/)?.[1]
    assert.equal(await chosen(), String(desk))
    await send(tab('channels', desk), 'name="channel"')
    assert.deepEqual(await channels(), [])
    assert.ok(await chosen())
  })

  test('a member and another business cannot set the channel', async () => {
    const form = await formOn(tab('channels'), a, 'name="channel"')
    await t.submit(form, member)
    const answer = await t.submit(form, b, { org: String(b.id) })
    assert.match(answer.text, /AI employee not found/)
    assert.deepEqual(await channels(), [])
    assert.deepEqual(await t.rows('select 1 from agent_channels where workspace_id = $1', [b.id]), [])
  })

  test('a copy to another business takes the settings and nothing that belongs to this one', async () => {
    await send('/app/knowledge', 'value="new"', { kind: 'note', title: 'Ours', content: 'Only for this business.' })
    const { id: item } = await t.one(`select id from knowledge_items where workspace_id = $1 and title = 'Ours'`, [a.id])
    await send(tab('knowledge'), 'name="section"', { [`k${item}`]: 'on' })
    await send(tab('handoff'), 'name="section"', { notify: a.userId })
    // Not offered before the owner has a second business.
    assert.ok(!(await t.forms(tab('basics'), a)).some((f) => f.html.includes('name="to"')))
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, [b.id, a.userId])
    const shown = await formOn(tab('basics'), a, 'name="to"')
    const answer = await t.submit(shown, a, { to: String(b.id) })
    assert.match(answer.text, /Copied to Biz rival/)
    const copy = await t.one('select * from ai_callers where workspace_id = $1 order by id desc limit 1', [b.id])
    const original = await agent(a.callerId)
    assert.deepEqual([copy.status, copy.published_version_id, copy.draft.instructions, copy.draft.fields], ['draft', null, original.draft.instructions, original.draft.fields])
    assert.deepEqual([copy.draft.knowledgeIds, copy.draft.knowledge, copy.draft.handoff.notifyUserId], [[], [], null])
    // Into a business where the person may not change employees: refused.
    await t.db.query(`update memberships set role = 'member' where workspace_id = $1 and user_id = $2`, [b.id, a.userId])
    const before = await t.rows('select 1 from ai_callers where workspace_id = $1', [b.id])
    assert.match((await t.submit(shown, a, { to: String(b.id) })).text, /cannot copy to that business/i)
    assert.ok(!(await t.forms(tab('basics'), a)).some((f) => f.html.includes('name="to"')))
    assert.equal((await t.rows('select 1 from ai_callers where workspace_id = $1', [b.id])).length, before.length)
    await t.db.query('delete from memberships where workspace_id = $1 and user_id = $2', [b.id, a.userId])
  })
})
