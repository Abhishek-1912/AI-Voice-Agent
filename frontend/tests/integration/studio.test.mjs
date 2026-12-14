// The AI employee screens, used the way a browser without JavaScript would.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b, member, lead
before(
  async () => {
    t = await start()
    a = await t.business('studio')
    b = await t.business('other')
    member = await t.person('studio-member')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, member.userId])
    await t.db.query(`delete from memberships where user_id = $1 and workspace_id <> $2`, [member.userId, a.id])
    lead = await t.one(`insert into leads (workspace_id, name, phone, consent) values ($1, 'Ravi', '+919000000001', 'Verified') returning id`, [a.id])
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const agent = (id) => t.one('select * from ai_callers where id = $1', [id])
const versions = (id) => t.rows('select * from agent_versions where agent_id = $1 order by number', [id])
const open = async (path, who = a) => (await t.request(path, { cookie: who.cookie }))
const formOn = async (path, who, ...parts) => {
  const found = (await t.forms(path, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${path}`)
  return found
}
/** Fills and sends the form a person sees on one tab. */
const send = async (id, tab, part, changes = {}, who = a) => t.submit(await formOn(`/app/agents/${id}?tab=${tab}`, who, part), who, changes)
const create = async (template = 'general', name = 'Helper') => {
  const answer = await t.submit(await formOn(`/app/agents/new?template=${template}`, a, 'name="template"'), a, { name, role: 'Receptionist', language: 'English' })
  const id = Number(answer.location?.match(/\/app\/agents\/(\d+)/)?.[1])
  assert.ok(id, `not created: ${answer.status} ${answer.text.match(/role="alert"[^>]*>[^<]*/)}`)
  return id
}
const publish = (id, note = '') => send(id, 'basics', 'name="note"', { note })

describe('creating and listing', { timeout: 120_000 }, () => {
  test('each template makes a draft with its own instructions, in the chosen language', async () => {
    const seen = new Set()
    for (const template of ['general', 'clinic', 'school', 'realestate']) {
      const row = await agent(await create(template, `From ${template}`))
      assert.deepEqual([row.status, row.draft.role, row.draft.language, row.published_version_id], ['draft', 'Receptionist', 'English', null])
      assert.match(row.draft.greeting, /^[\x20-\x7e]+$/) // English words for an English caller
      seen.add(row.draft.instructions)
    }
    assert.equal(seen.size, 4)
  })

  test('the list shows name, status and recent calls, and hides archived ones', async () => {
    const id = await create('clinic', 'Listed helper')
    await t.db.query(`insert into calls (workspace_id, ai_caller_id, contact, phone, direction, status, outcome, duration_sec) values ($1, $2, 'c', '—', 'Inbound', 'Completed', 'o', 120)`, [a.id, id])
    let page = (await open('/app/agents')).text
    assert.match(page, /Listed helper/)
    assert.match(page, /Draft/)
    assert.match(page.replaceAll('<!-- -->', ''), /1 call · 2 min in 7 days/)
    await send(id, 'basics', 'value="archive"')
    assert.doesNotMatch((await open('/app/agents')).text, /Listed helper/)
    assert.match((await open('/app/agents?archived=1')).text, /Listed helper/)
  })
})

describe('editing, publishing and the states', { timeout: 200_000 }, () => {
  test('a saved change waits as a draft until it is published', async () => {
    await send(a.callerId, 'basics', 'name="description"', { name: 'Renamed', role: 'Front desk', description: 'For mornings.' })
    let row = await agent(a.callerId)
    assert.deepEqual([row.draft.name, row.draft.role, row.description, row.name], ['Renamed', 'Front desk', 'For mornings.', 'studio caller'])
    const page = (await open(`/app/agents/${a.callerId}?tab=basics`)).text
    assert.match(page, /Unpublished changes/)
    assert.match(page, /<li>Name<\/li>/)
    await publish(a.callerId, 'New name')
    row = await agent(a.callerId)
    assert.equal(row.name, 'Renamed')
    assert.deepEqual((await versions(a.callerId)).map((v) => [v.number, v.note]), [[1, ''], [2, 'New name']])
    assert.doesNotMatch((await open(`/app/agents/${a.callerId}`)).text, /Unpublished changes/)
  })

  test('instructions, rules, details and call length are saved', async () => {
    await send(a.callerId, 'instructions', 'name="instructions"', {
      instructions: 'Line one.\r\nLine two.', always: 'Confirm the name\r\n\r\nBe brief', never: 'Promise a price', collect: 'Name, City', minutes: '3',
    })
    const { draft } = await agent(a.callerId)
    assert.deepEqual([draft.instructions, draft.rules.always, draft.rules.never, draft.maxCallSeconds], ['Line one.\nLine two.', ['Confirm the name', 'Be brief'], ['Promise a price'], 180])
    assert.deepEqual(draft.fields.map((f) => f.label), ['Name', 'City'])
  })

  test('the chosen voice and speed reach the speech service', async () => {
    const page = (await open(`/app/agents/${a.callerId}?tab=voice`)).text
    assert.match(page, /value="kabir"/)
    await send(a.callerId, 'voice', 'name="greeting"', { language: 'Hindi', voice: 'kabir', pace: '1.1', tone: 'warm', formality: 'casual', notes: 'Smile.', greeting: 'नमस्ते।' })
    await publish(a.callerId)
    const call = t.call(a, { hold: 2 })
    const { callId } = await call.started
    await call.left
    await t.finished(callId)
    assert.equal(t.voices().at(-1), 'kabir 1.1')
    assert.match(t.prompts().at(-1), /warm/)
  })

  test('saving a tab without touching it leaves nothing to publish', async () => {
    const id = await create('clinic', 'Untouched')
    await t.publish(a, { instructions: 'Line one.\r\nLine two.' }, id)
    await send(id, 'voice', 'name="greeting"')
    await send(id, 'instructions', 'name="instructions"')
    assert.doesNotMatch((await open(`/app/agents/${id}`)).text, /Unpublished changes/)
    const list = (await open('/app/agents')).text
    const card = list.slice(list.indexOf('Untouched')).split('in 7 days')[0]
    assert.doesNotMatch(card, /Unpublished changes/)
    await send(id, 'basics', 'value="archive"')
  })

  test('a save from an old page is refused and says so', async () => {
    const old = await formOn(`/app/agents/${a.callerId}?tab=basics`, a, 'name="description"')
    await send(a.callerId, 'basics', 'name="description"', { role: 'First' })
    const answer = await t.submit(old, a, { role: 'Second' })
    assert.match(answer.text, /Someone else changed this employee/)
    assert.equal((await agent(a.callerId)).draft.role, 'First')
  })

  test('restoring a version copies it to the draft and publishes nothing', async () => {
    const before = await versions(a.callerId)
    const form = await formOn(`/app/agents/${a.callerId}?tab=versions`, a, `name="version" value="${before[0].id}"`)
    await t.submit(form, a)
    const row = await agent(a.callerId)
    assert.deepEqual(row.draft, before[0].config)
    assert.equal(row.published_version_id, before.at(-1).id)
    assert.equal((await versions(a.callerId)).length, before.length)
  })

  test('the buttons follow the state, and only an archived one can be deleted', async () => {
    const id = await create('general', 'Stateful')
    const has = async (action, who = a) => (await t.forms(`/app/agents/${id}`, who)).some((form) => form.html.includes(`value="${action}"`))
    assert.deepEqual([await has('pause'), await has('resume'), await has('archive')], [false, false, true])
    await publish(id)
    assert.deepEqual([await has('pause'), await has('resume')], [true, false])
    await send(id, 'basics', 'value="pause"')
    assert.equal((await agent(id)).status, 'paused')
    assert.deepEqual([await has('pause'), await has('resume')], [false, true])
    await send(id, 'basics', 'value="resume"')
    const remove = () => t.request(`/api/ai-callers/${id}`, { method: 'DELETE', cookie: a.cookie })
    assert.equal((await remove()).status, 409)
    await send(id, 'basics', 'value="archive"')
    assert.equal((await agent(id)).status, 'archived')
    await send(id, 'basics', 'value="restore"')
    assert.equal((await agent(id)).status, 'paused')
    await send(id, 'basics', 'value="archive"')
    assert.equal((await remove()).status, 200)
    assert.equal(await agent(id), undefined)
  })

  test('the lead call page offers only published employees', async () => {
    const id = await create('general', 'Not ready yet')
    const page = (await open(`/app/leads/${lead.id}/call`)).text
    assert.doesNotMatch(page, /Not ready yet/)
    assert.match(page, /studio caller|Renamed/)
    assert.ok(id)
  })
})

describe('who sees and changes what', { timeout: 120_000 }, () => {
  test('a member sees the settings and can test the live one, but changes nothing', async () => {
    const before = await agent(a.callerId)
    const forms = await t.forms(`/app/agents/${a.callerId}`, member)
    assert.ok(!forms.some((form) => /value="(pause|archive)"|name="note"/.test(form.html)))
    assert.match((await open(`/app/agents/${a.callerId}?tab=instructions`, member)).text, /<fieldset[^>]*disabled/)
    assert.doesNotMatch((await open('/app/agents', member)).text, /New employee/)
    await send(a.callerId, 'basics', 'name="description"', { role: 'By member' }, member)
    const shown = await formOn(`/app/agents/${a.callerId}?tab=basics`, a, 'name="description"')
    await t.submit(shown, member, { role: 'By member' })
    assert.deepEqual((await agent(a.callerId)).draft, before.draft)
    assert.match((await open(`/app/agents/${a.callerId}?tab=test`, member)).text, /Start test call/)
  })

  test("another business cannot open or change this one's employee", async () => {
    assert.equal((await open(`/app/agents/${a.callerId}`, b)).status, 404)
    const before = await agent(a.callerId)
    // Naming their own business gets past the form check, so the business filter itself must hold.
    for (const [tab, part, changes] of [['basics', 'name="description"', { role: 'By stranger' }], ['basics', 'value="pause"', {}], ['basics', 'value="archive"', {}]]) {
      const found = (await t.forms(`/app/agents/${a.callerId}?tab=${tab}`, a)).find((form) => form.html.includes(part))
      if (!found) continue
      const answer = await t.submit(found, b, { ...changes, org: String(b.id) })
      assert.match(answer.text, /AI employee not found/)
    }
    const after_ = await agent(a.callerId)
    assert.deepEqual([after_.draft, after_.status], [before.draft, before.status])
  })
})
