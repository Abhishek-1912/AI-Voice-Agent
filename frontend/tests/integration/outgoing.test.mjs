// Outgoing webhooks: new leads, bookings and finished calls are sent to the business's own web address.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, member, receiver, url
const got = []
let answer = 200
before(
  async () => {
    receiver = createServer((request, response) => {
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => {
        got.push({ body, headers: request.headers, status: answer, data: JSON.parse(body) })
        response.writeHead(answer).end()
      })
    })
    await new Promise((resolve) => receiver.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${receiver.address().port}/hook`
    t = await start({ WEBHOOK_POLL_MS: '200', WEBHOOK_RETRY_SECONDS: '0.3', WEBHOOK_ALLOW_LOCAL: '1' })
    a = await t.business('hooks')
    member = await t.person('watcher2')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, member.userId])
    member.cookie = `${member.cookie}; org=${a.id}`
  },
  { timeout: 120_000 },
)
after(async () => {
  receiver?.close()
  await t.stop()
})

const form = async (marker, who = a) => {
  const found = (await t.forms('/app/integrations', who)).find((f) => f.html.includes(marker))
  assert.ok(found, `no form with ${marker}`)
  return found
}
const save = async (address, who = a) => t.submit(await form('name="url"', who), who, { url: address })
const page = async () => (await t.request('/app/integrations', { cookie: a.cookie })).text
const of = (event) => got.filter((g) => g.data.event === event)
const arrives = (event, n = 1) => t.waitFor(async () => of(event).length >= n, event, 20_000)
const quiet = (ms = 1500) => new Promise((resolve) => setTimeout(resolve, ms))
const waiting = async () => (await t.one('select count(*)::int as n from outgoing_events')).n
const lead = (name, phone) => t.db.query(`insert into leads (workspace_id, name, phone) values ($1, $2, $3)`, [a.id, name, phone])
const secretNow = async () => (await t.one('select secret from outgoing_hooks where workspace_id = $1', [a.id])).secret

describe('outgoing webhooks', { timeout: 200_000 }, () => {
  test('without an address nothing is queued or sent', async () => {
    await lead('Nobody Listens', '+919000000001')
    assert.equal(await waiting(), 0)
  })

  test('an owner saves an address and sees the signing secret', async () => {
    await save(url)
    const secret = await secretNow()
    assert.match(secret, /^[0-9a-f]{64}$/)
    assert.ok((await page()).includes(secret))
    const activity = await t.rows('select action from activity where workspace_id = $1', [a.id])
    assert.ok(activity.some((r) => r.action === 'Changed the outgoing web address'))
  })

  test('the test button sends a signed message', async () => {
    await t.submit(await form('Send test'), a, {})
    await arrives('test')
    const [sent] = of('test')
    assert.equal(sent.data.business, 'Biz hooks')
    assert.equal(sent.headers['x-upliftcalls-signature'], `sha256=${createHmac('sha256', await secretNow()).update(sent.body).digest('hex')}`)
  })

  test('a new lead is sent, and a whole list added at once is not', async () => {
    await lead('Anil New', '+919000000002')
    await arrives('lead.new')
    assert.deepEqual(of('lead.new')[0].data.data, { name: 'Anil New', phone: '+919000000002', source: 'Manual entry', interest: null, consent: 'Missing' })
    await t.db.query(`insert into leads (workspace_id, name, phone) values ($1, 'B', '+919000000003'), ($1, 'C', '+919000000004')`, [a.id])
    await quiet()
    assert.equal(of('lead.new').length, 1)
  })

  test('a booked appointment is sent', async () => {
    await t.db.query(`insert into appointments (workspace_id, name, phone, starts_at) values ($1, 'Bina', '+919000000005', '2030-01-02T05:30:00Z')`, [a.id])
    await arrives('appointment.booked')
    assert.deepEqual(of('appointment.booked')[0].data.data, { name: 'Bina', phone: '+919000000005', startsAt: '2030-01-02T05:30:00.000Z', status: 'Requested' })
  })

  test('a finished call is sent once, without the words of the call', async () => {
    const { rows } = await t.db.query(
      `insert into calls (workspace_id, contact, phone, direction, status, outcome, state, processing, summary, transcript)
       values ($1, 'Chitra', '+919000000006', 'Inbound', 'Completed', 'Booked', 'COMPLETED', 'pending', 'SECRET SUMMARY', '[{"speaker":"Caller","text":"SECRET WORDS","t":"0:01"}]')
       returning id`,
      [a.id],
    )
    await quiet(800)
    assert.equal(of('call.finished').length, 0)
    await t.db.query(`update calls set processing = 'done' where id = $1`, [rows[0].id])
    await t.db.query(`update calls set processing = 'done' where id = $1`, [rows[0].id])
    await arrives('call.finished')
    await quiet()
    assert.equal(of('call.finished').length, 1)
    const [sent] = of('call.finished')
    assert.equal(sent.data.data.contact, 'Chitra')
    assert.equal(sent.data.data.outcome, 'Booked')
    assert.doesNotMatch(sent.body, /SECRET/)
  })

  test('a code number saved in an old outcome is hidden before it is sent', async () => {
    const { rows } = await t.db.query(
      `insert into calls (workspace_id, contact, phone, direction, agent, status, outcome, state, processing) values ($1, 'Old', '+919000000009', 'Inbound', 'Test', 'Completed', 'Gave OTP 482913', 'COMPLETED', 'pending') returning id`,
      [a.id],
    )
    await t.db.query(`update calls set processing = 'done' where id = $1`, [rows[0].id])
    await arrives('call.finished', 2)
    assert.equal(of('call.finished')[1].data.data.outcome, 'Gave OTP [hidden]')
  })

  test('a refused message is tried again, and the page says how the last one went', async () => {
    answer = 500
    await lead('Deepa Retry', '+919000000007')
    await arrives('lead.new', 2)
    await t.waitFor(async () => (await page()).includes('answered 500'), 'the failure on the page')
    answer = 200
    await t.waitFor(async () => of('lead.new').some((g) => g.data.data.name === 'Deepa Retry' && g.status === 200), 'the retry')
    await t.waitFor(async () => (await waiting()) === 0, 'an empty queue')
    await t.waitFor(async () => (await page()).includes('Last message delivered'), 'the success on the page')
  })

  test('it gives up after five tries', async () => {
    answer = 500
    await lead('Esha Gives Up', '+919000000008')
    await t.waitFor(async () => (await waiting()) === 0, 'giving up', 40_000)
    assert.equal(of('lead.new').filter((g) => g.data.data.name === 'Esha Gives Up').length, 5)
    answer = 200
  })

  test('a member cannot change it, and a bad address is refused', async () => {
    const ownersForm = await form('name="url"')
    assert.match((await t.submit(ownersForm, member, { url })).text, /Only an owner or admin/)
    assert.match((await save('http://example.com/x')).text, /https/)
    assert.equal((await t.one('select url from outgoing_hooks where workspace_id = $1', [a.id])).url, url)
    assert.ok(!(await t.request('/app/integrations', { cookie: member.cookie })).text.includes(await secretNow()))
  })

  test('an empty address removes it', async () => {
    await save('')
    assert.equal((await t.one('select count(*)::int as n from outgoing_hooks')).n, 0)
    await lead('Farah Quiet', '+919000000009')
    assert.equal(await waiting(), 0)
  })
})
