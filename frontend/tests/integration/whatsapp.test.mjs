// WhatsApp messages in TEST MODE: templates, who may be messaged, and a record of each message. Nothing is ever sent.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import pg from 'pg'
import * as consent from '../../lib/consent.ts'
import * as dnc from '../../lib/suppression.ts'
import * as whatsapp from '../../lib/whatsapp.ts'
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
const said = { method: 'phone_call', wording: 'Yes, message me.', obtainedOn: '2026-01-05' }
const business = async (tag) => {
  const who = await t.business(tag)
  return { ...who, actor: { workspaceId: who.id, userId: who.userId, role: 'owner' } }
}
const add = async (actor, agreed = true) => {
  const row = { name: `Asha ${++n}`, phone: `+9195${String(60000000 + n)}`, source: 'Manual entry', interest: 'a 2 BHK', ...(agreed ? { status: 'Verified', evidence: said } : { status: 'Missing' }) }
  const [id] = await consent.addLeads(pool, actor, [row], 'lead_form')
  return id
}
const template = async (who, body = 'Hello {{name}}, thank you for your interest in {{interest}}. — {{business}}', name = `Hello ${++n}`) => {
  const made = await whatsapp.addTemplate(pool, who.actor, { name, body })
  assert.equal(made.ok, true, made.error)
  return made.id
}

describe('message templates', { timeout: 120_000 }, () => {
  test('placeholders are filled in from the lead and the business', () => {
    assert.equal(whatsapp.render('Hi {{name}}, {{interest}} at {{business}}.', { name: 'Asha', interest: 'a villa', business: 'Sunrise' }), 'Hi Asha, a villa at Sunrise.')
    assert.equal(whatsapp.render('Hi {{name}}{{interest}}', { name: 'Asha', interest: '' }), 'Hi Asha')
  })

  test('an owner makes and removes templates; the name is needed, unique and the words are limited', async () => {
    const who = await business('templates')
    const id = await template(who, 'Hello {{name}}', 'Welcome')
    assert.equal((await whatsapp.addTemplate(pool, who.actor, { name: 'welcome', body: 'x' })).ok, false, 'the same name again, in other letters')
    for (const bad of [{ name: ' ', body: 'x' }, { name: 'a', body: ' ' }, { name: 'a', body: 'x'.repeat(1001) }, { name: 'x'.repeat(61), body: 'x' }, { name: 'a', body: 'Hi {{password}}' }])
      assert.equal((await whatsapp.addTemplate(pool, who.actor, bad)).ok, false, JSON.stringify(bad).slice(0, 40))
    assert.deepEqual((await whatsapp.listTemplates(pool, who.id)).map((x) => x.id), [id])
    assert.deepEqual(await whatsapp.removeTemplate(pool, who.actor, id), { ok: true })
    assert.deepEqual(await whatsapp.listTemplates(pool, who.id), [])
  })

  test('a member may not make or remove templates, and another business cannot touch them', async () => {
    const who = await business('rights')
    const other = await business('other')
    const id = await template(who)
    assert.equal((await whatsapp.addTemplate(pool, { ...who.actor, role: 'member' }, { name: 'x', body: 'x' })).ok, false)
    assert.equal((await whatsapp.removeTemplate(pool, { ...who.actor, role: 'member' }, id)).ok, false)
    assert.equal((await whatsapp.removeTemplate(pool, other.actor, id)).ok, false)
    assert.equal((await whatsapp.listTemplates(pool, other.id)).length, 0)
  })

  test('there is a limit of fifty templates', async () => {
    const who = await business('many')
    for (let i = 0; i < whatsapp.MAX_TEMPLATES; i++) await template(who, 'x', `T${i}`)
    assert.equal((await whatsapp.addTemplate(pool, who.actor, { name: 'one more', body: 'x' })).ok, false)
  })
})

describe('sending in TEST MODE', { timeout: 120_000 }, () => {
  test('a message is written out and kept as a test, and nothing is sent', async () => {
    const who = await business('send')
    const lead = await add(who.actor)
    const sent = await whatsapp.send(pool, who.actor, lead, await template(who))
    assert.equal(sent.ok, true, sent.error)
    const [message] = await whatsapp.history(pool, who.id, lead)
    assert.equal(message.status, 'Test')
    assert.match(message.body, /^Hello Asha \d+, thank you for your interest in a 2 BHK\. — Biz send$/)
    assert.equal(whatsapp.LIVE_ENABLED, false)
  })

  test('people without consent or on the Do Not Call list are not messaged, and nothing is kept', async () => {
    const who = await business('consent')
    const id = await template(who)
    const unsure = await add(who.actor, false)
    const listed = await add(who.actor)
    await dnc.addNumber(pool, who.actor, (await t.one('select phone from leads where id = $1', [listed])).phone, '')
    for (const lead of [unsure, listed]) {
      assert.equal((await whatsapp.send(pool, who.actor, lead, id)).ok, false)
      assert.deepEqual(await whatsapp.history(pool, who.id, lead), [])
    }
  })

  test('one person gets at most three a day', async () => {
    const who = await business('daily')
    const lead = await add(who.actor)
    const id = await template(who)
    for (let i = 0; i < 3; i++) assert.equal((await whatsapp.send(pool, who.actor, lead, id)).ok, true)
    const fourth = await whatsapp.send(pool, who.actor, lead, id)
    assert.equal(fourth.ok, false)
    assert.match(fourth.error, /three/i)
    assert.equal((await whatsapp.history(pool, who.id, lead)).length, 3)
  })

  test('a lead or template from another business is refused', async () => {
    const who = await business('mine')
    const other = await business('theirs')
    const lead = await add(who.actor)
    const theirs = await add(other.actor)
    assert.equal((await whatsapp.send(pool, who.actor, theirs, await template(who))).ok, false)
    assert.equal((await whatsapp.send(pool, who.actor, lead, await template(other))).ok, false)
  })

  test('removing a template keeps the messages already written', async () => {
    const who = await business('keep')
    const lead = await add(who.actor)
    const id = await template(who)
    await whatsapp.send(pool, who.actor, lead, id)
    await whatsapp.removeTemplate(pool, who.actor, id)
    assert.equal((await whatsapp.history(pool, who.id, lead)).length, 1)
  })

  test('deleting a lead deletes its messages', async () => {
    const who = await business('gone')
    const lead = await add(who.actor)
    await whatsapp.send(pool, who.actor, lead, await template(who))
    await pool.query('delete from leads where id = $1', [lead])
    assert.equal(Number((await t.one('select count(*) as n from whatsapp_messages where workspace_id = $1', [who.id])).n), 0)
  })
})

describe('the pages', { timeout: 120_000 }, () => {
  test('a template is made on its page and sent from the lead page, as TEST MODE', async () => {
    const who = await business('screen')
    const lead = await add(who.actor)
    const make = (await t.forms('/app/whatsapp', who)).find((f) => f.html.includes('name="body"'))
    await t.submit(make, who, { name: 'Greeting', body: 'Hello {{name}}' })
    const page = (await t.request('/app/whatsapp', { cookie: who.cookie })).text
    assert.match(page, /TEST MODE/)
    assert.match(page, /Greeting/)

    const send = (await t.forms(`/app/leads/${lead}`, who)).find((f) => f.html.includes('name="templateId"'))
    await t.submit(send, who)
    const shown = (await t.request(`/app/leads/${lead}`, { cookie: who.cookie })).text
    assert.match(shown, /Hello Asha \d+/)
    assert.match(shown, /Test, not sent/)
  })
})
