// One new business goes through the whole free journey, each step on the screen a person would use.
// Two steps differ: the call is made by the scripted browser, and the lead is written straight into the
// database because the "Add lead" form only appears after a click. Consent is then recorded on the screen.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { APP, start } from './harness.mjs'

let t
const owner = { email: 'journey-owner@example.test', password: 'journey-password-1' }
const teammate = { email: 'journey-teammate@example.test', password: 'journey-password-2' }
let business, employee, lead, call

before(async () => (t = await start()), { timeout: 120_000 })
after(() => t.stop())

/** Adds new cookies, keeping only the latest choice of business. */
const jar = (old, added) => [old, added].filter(Boolean).join('; ').replace(/org=\d+; (?=.*org=)/g, '')

async function register(who, name, businessName, callbackURL = '/app') {
  const sent = await t.request('/api/auth/sign-up/email', { method: 'POST', body: { email: who.email, password: who.password, name, businessName, callbackURL } })
  assert.equal(sent.status, 200, sent.text)
  const verified = await t.request(t.linkIn(await t.mailFor(who.email, 'Confirm')))
  who.cookie = verified.cookies
  assert.ok(who.cookie, 'confirming the email did not sign them in')
  return new URL(verified.location, APP).pathname
}

/** The form on a screen that holds all the given parts. */
async function formOn(path, who, ...parts) {
  const found = (await t.forms(path, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${path}`)
  return found
}

/** Fills in a form and sends it, and fails if the screen answered with an error. */
async function send(path, who, parts, changes) {
  const answer = await t.submit(await formOn(path, who, ...parts), who, changes)
  assert.ok(answer.status === 200 || answer.status === 303, `${path} answered ${answer.status}`)
  return answer
}

const see = async (path, who = owner) => {
  const page = await t.request(path, { cookie: who.cookie })
  assert.equal(page.status, 200, `${path} answered ${page.status}`)
  return page.text.replaceAll('<!-- -->', '')
}

describe('the whole free journey', { timeout: 200_000 }, () => {
  test('1. a new owner registers, confirms the email and has a business', async () => {
    await register(owner, 'Sita', 'Sita Dental')
    assert.match(await see('/app'), /Sita Dental/)
    business = (await t.one('select m.workspace_id as id, u.id as "userId" from memberships m join "user" u on u.id = m.user_id where u.email = $1', [owner.email]))
  })

  test('2. the owner describes the business and adds knowledge', async () => {
    await send('/app/business', owner, ['name="address"'], { name: 'Sita Dental', opens: '09:00', closes: '18:00', address: 'MG Road, Vijayawada', fees: 'Check-up 300 rupees' })
    await send('/app/knowledge', owner, ['name="content"'], { title: 'Parking', content: 'Free parking behind the building.' })
    assert.match(await see('/app/business'), /MG Road, Vijayawada/)
    assert.match(await see('/app/knowledge'), /Free parking behind the building/)
  })

  test('3. the owner creates an AI employee and publishes it', async () => {
    const made = await send('/app/agents/new', owner, ['name="template"'], { name: 'Asha', role: 'Receptionist', language: 'English' })
    assert.match(made.location ?? '', /\/app\/agents\/\d+/, 'creating did not open the new employee')
    employee = Number(made.location.match(/\/app\/agents\/(\d+)/)[1])
    // Knowledge is used only after it is ticked on the employee's Knowledge tab.
    const item = await t.one(`select id from knowledge_items where workspace_id = $1 and title = 'Parking'`, [business.id])
    await send(`/app/agents/${employee}?tab=knowledge`, owner, ['value="knowledge"'], { [`k${item.id}`]: 'on' })
    await send(`/app/agents/${employee}`, owner, ['name="revision"', 'name="note"'], { note: 'first' })
    const saved = await t.one('select status, published_version_id from ai_callers where id = $1', [employee])
    assert.equal(saved.status, 'published')
    assert.ok(saved.published_version_id)
  })

  test('4. a lead gets consent and is called in the browser', async () => {
    lead = await t.one(`insert into leads (workspace_id, name, phone) values ($1, 'Ravi Kumar', '+919000000001') returning id`, [business.id])
    await send(`/app/leads/${lead.id}/consent`, owner, ['name="status"'], {
      status: 'granted',
      consentMethod: 'website_form',
      consentWording: 'I agree to be called about my visit.',
      consentDate: '',
    })
    assert.equal((await t.one('select consent from leads where id = $1', [lead.id])).consent, 'Verified')
    const browser = t.call({ cookie: owner.cookie, callerId: employee }, { leadId: lead.id, hold: 6 })
    const started = await browser.started
    assert.equal(started.status, 200, JSON.stringify(started))
    await browser.left
    call = await t.finished(started.callId)
    const prompt = t.prompts().at(-1)
    for (const fact of [/MG Road, Vijayawada/, /Free parking behind the building/, /Ravi Kumar/]) assert.match(prompt, fact)
  })

  test('5. the call record holds the transcript and summary, and is marked TEST MODE', async () => {
    assert.equal(call.state, 'COMPLETED')
    assert.equal(call.is_test, true)
    assert.ok(call.transcript.length > 0)
    assert.ok(call.summary)
    const page = await see('/app/calls')
    for (const shown of [/Ravi Kumar/, /TEST MODE/, /tomorrow at 5 pm/]) assert.match(page, shown)
    assert.equal((await t.request(`/api/recording/${call.id}`, { cookie: owner.cookie })).status, 200)
  })

  test('6. the appointment asked for on the call is listed', async () => {
    assert.equal((await t.rows('select 1 from appointments where workspace_id = $1 and session_id = $2', [business.id, call.session_id])).length, 1)
    assert.match(await see('/app/appointments'), /Ravi Kumar/)
  })

  test('7. a teammate is invited, joins and sees the call', async () => {
    await send('/app/team', owner, ['name="email"'], { email: teammate.email, role: 'member' })
    const path = new URL(t.linkIn(await t.mailFor(teammate.email, 'You are invited'))).pathname
    assert.equal(await register(teammate, 'Gopal', 'Unused', path), path)
    const joined = await send(path, teammate, ['name="token"'])
    teammate.cookie = jar(teammate.cookie, joined.cookies)
    assert.match(await see('/app/calls', teammate), /Ravi Kumar/)
  })

  test('8. billing and analytics show the usage without calling it a real call', async () => {
    assert.match(await see('/app/billing'), /1 calls?/)
    const analytics = await see('/app/analytics')
    assert.match(analytics, /data-total="tests">1</)
    assert.match(analytics, /data-total="calls"[^>]*>0</)
    assert.equal((await t.rows('select 1 from usage_events where workspace_id = $1', [business.id])).length, 1)
  })
})
