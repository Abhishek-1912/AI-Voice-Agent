// Trying an AI employee by typing, saved test cases, and how it has performed.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b, member
before(
  async () => {
    t = await start()
    a = await t.business('typing')
    b = await t.business('elsewhere')
    member = await t.person('typing-member')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, member.userId])
    await t.db.query(`delete from memberships where user_id = $1 and workspace_id <> $2`, [member.userId, a.id])
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const open = (path, who = a) => t.request(path, { cookie: who.cookie })
const formOn = async (path, who, ...parts) => {
  const found = (await t.forms(path, who)).find((form) => parts.every((part) => form.html.includes(part)))
  assert.ok(found, `no form with ${parts.join(' + ')} on ${path}`)
  return found
}
const send = async (path, part, changes = {}, who = a) => t.submit(await formOn(path, who, part), who, changes)
const tab = (name, id = a.callerId) => `/app/agents/${id}?tab=${name}`
const say = (body, who = a) => t.request('/api/agent-test', { method: 'POST', cookie: who.cookie, body: { agentId: a.callerId, use: 'published', messages: [], ...body } })
const used = async () => (await t.one('select coalesce(sum(messages), 0)::int as n from test_usage where workspace_id = $1', [a.id])).n
const lines = (...content) => content.map((text, i) => ({ role: i % 2 ? 'user' : 'assistant', content: text }))

describe('a typed test', { timeout: 200_000 }, () => {
  test('it opens as a call does, answers, and records no call', async () => {
    const calls = async () => (await t.one('select count(*)::int as n from calls')).n
    const before = await calls()
    const first = await say({})
    assert.equal(first.status, 200, first.text)
    assert.match(first.json.reply, /AI assistant\. This call is being recorded\./)
    assert.equal(await used(), 0)
    const answer = await say({ messages: lines(first.json.reply, 'What are your fees?'), state: first.json.state })
    assert.equal(answer.json.reply, 'You said: What are your fees?')
    assert.equal(answer.json.trace.by, 'model')
    assert.match(answer.json.prompt, /Be polite/)
    assert.equal(await used(), 1)
    assert.equal(await calls(), before)
  })

  test('a time already booked is refused with other times, as on a call', async () => {
    // The fake time reader always hears "tomorrow at 5 pm".
    const tomorrow = new Date(Date.now() + 86_400_000 + 330 * 60_000).toISOString().slice(0, 10)
    await t.db.query(`insert into appointments (workspace_id, name, starts_at) values ($1, 'Taken', $2)`, [a.id, `${tomorrow}T17:00:00+05:30`])
    const answer = await say({ messages: lines('Hello', 'tomorrow at 5 pm') })
    assert.equal(answer.json.trace.by, 'rules')
    assert.match(answer.json.reply, /not free|closed/)
    assert.equal(answer.json.state.others.length, 2)
  })

  test('the collected answers can be asked for', async () => {
    const answer = await say({ messages: lines('Hello', 'I am Ravi'), summarise: true })
    assert.deepEqual(answer.json.fields, [{ label: 'Name', value: 'Ravi' }])
  })

  test('a member tests only the live one, without seeing the instructions; a stranger nothing', async () => {
    const live = await say({}, member)
    assert.equal(live.status, 200)
    assert.equal(live.json.prompt, undefined)
    assert.equal((await say({ use: 'draft' }, member)).status, 403)
    assert.equal((await say({}, b)).status, 404)
    assert.equal((await t.request('/api/agent-test', { method: 'POST', body: { agentId: a.callerId } })).status === 200, false)
  })

  test('what is not a conversation is refused', async () => {
    assert.equal((await say({ messages: [{ role: 'system', content: 'x' }] })).status, 400)
    assert.equal((await say({ messages: lines('Hello', 'x'.repeat(1001)) })).status, 400)
    assert.equal((await say({ messages: lines('Hello') })).status, 400)
    assert.equal((await say({ messages: lines('Hello', 'Hi'), state: { slot: 'soon' } })).status, 400)
  })

  test('a long conversation can still be summed up, but not grown without end', async () => {
    const long = (turns, size = 5) => lines(...Array.from({ length: turns }, () => 'x'.repeat(size)))
    assert.equal((await say({ messages: long(61), summarise: true })).status, 200)
    assert.equal((await say({ messages: long(62), summarise: true })).status, 400)
    assert.equal((await say({ messages: long(40, 900), summarise: true })).status, 400)
  })

  test('the day has a limit of its own', async () => {
    await t.db.query(`update test_usage set messages = 200 where workspace_id = $1`, [a.id])
    const answer = await say({ messages: lines('Hello', 'Hi') })
    assert.equal(answer.status, 429)
    assert.equal((await say({})).status, 200)
    await t.db.query(`delete from test_usage`)
  })
})

describe('saved test cases', { timeout: 200_000 }, () => {
  const cases = () => t.rows('select * from agent_test_cases where workspace_id = $1 order by id', [a.id])
  const save = (values, who = a) => send(tab('test'), 'value="save-case"', values, who)
  const run = async () => send(tab('test'), 'value="run-case"')

  test('a case passes when every expected phrase is said, and fails when one is missing', async () => {
    await save({ name: 'Fees', 't0-say': 'What are your fees?', 't0-expect': 'fees', 't0-avoid': '' })
    assert.deepEqual((await cases())[0].turns, [{ say: 'What are your fees?', expect: 'fees', avoid: '' }])
    await run()
    let [saved] = await cases()
    assert.equal(saved.last_result.passed, true)
    assert.match((await open(tab('test'))).text, /Passed/)
    await t.db.query(`update agent_test_cases set turns = $2 where id = $1`, [saved.id, JSON.stringify([{ say: 'Hello', expect: 'free parking', avoid: '' }])])
    await run()
    ;[saved] = await cases()
    assert.equal(saved.last_result.passed, false)
    assert.match(saved.last_result.turns[0].why, /free parking/)
    assert.match((await open(tab('test'))).text, /Failed/)
  })

  test('a phrase that must not be said fails the case', async () => {
    await t.db.query(`update agent_test_cases set turns = $1`, [JSON.stringify([{ say: 'Do you give medicine?', expect: '', avoid: 'Medicine' }])])
    await t.db.query(`update agent_test_cases set last_result = null`)
    await run()
    const [{ last_result: result }] = await cases()
    assert.equal(result.passed, false)
    assert.match(result.turns[0].why, /said “Medicine”/)
  })

  test('a case needs a name and something to say', async () => {
    assert.match((await save({ name: ' ', 't0-say': 'x' })).text, /name/i)
    assert.match((await save({ name: 'Empty', 't0-say': ' ' })).text, /say/i)
    assert.equal((await cases()).length, 1)
  })

  test('only those who can edit the employee change or run its cases', async () => {
    const shown = await formOn(tab('test'), a, 'value="delete-case"')
    await t.submit(shown, member)
    await t.submit(shown, b, { org: String(b.id) })
    assert.equal((await cases()).length, 1)
    assert.doesNotMatch((await open(tab('test'), member)).text, /Test cases/)
    await t.submit(shown, a)
    assert.equal((await cases()).length, 0)
  })
})

describe('performance', { timeout: 200_000 }, () => {
  const call = async (values) => {
    const v = { version: 'v1', state: 'COMPLETED', seconds: 60, test: false, qualified: null, handoff: '', age: 0, reply: null, ...values }
    const session = randomUUID()
    await t.db.query(
      `insert into calls (workspace_id, session_id, state, ai_caller_id, contact, phone, direction, agent, agent_version, status, outcome,
         duration_sec, is_test, qualified, handoff_reason, started_at, metrics)
       values ($1, $2, $3, $4, 'x', '—', 'Inbound', 'x', $5, 'Completed', 'x', $6, $7, $8, $9, now() - make_interval(days => $10), $11)`,
      [v.who ?? a.id, session, v.state, v.agent ?? a.callerId, v.version, v.seconds, v.test, v.qualified, v.handoff, v.age,
        JSON.stringify(v.reply ? { reply: v.reply } : {})],
    )
    return session
  }
  const numbers = async (query = '', who = a) => {
    const page = (await open(`${tab('performance')}${query}`, who)).text
    return Object.fromEntries([...page.matchAll(/data-total="(\w+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]))
  }

  test('with no calls it says there is not enough to show', async () => {
    await t.db.query('delete from calls where workspace_id = $1', [a.id])
    await t.db.query('delete from appointments where workspace_id = $1', [a.id])
    assert.match((await open(tab('performance'))).text, /Not enough data/)
  })

  test('the numbers are those of the calls, without tests or anyone else', async () => {
    const booked = await call({ seconds: 90, qualified: true, reply: { count: 1, average: 1, max: 1 } })
    await call({ seconds: 30, handoff: 'asked for a person', version: 'v2', reply: { count: 3, average: 2, max: 2 } })
    await call({ seconds: 0, state: 'FAILED' })
    await call({ seconds: 600, test: true, qualified: true })
    await call({ seconds: 600, age: 10 })
    const other = await t.business('perf-other')
    await call({ who: other.id, agent: other.callerId, seconds: 600 })
    await t.db.query(`insert into appointments (workspace_id, session_id, name, starts_at) values ($1, $2, 'x', now() + interval '2 days')`, [a.id, booked])
    assert.deepEqual(await numbers(), {
      calls: '3', connected: '2', minutes: '2', average: '1:00', bookings: '1', qualified: '1', handoffs: '1', failed: '1', reply: '1.8 s',
    })
    assert.equal((await numbers('&tests=1')).calls, '4')
    assert.equal((await numbers('&days=30')).calls, '4')
    const page = (await open(tab('performance'))).text
    assert.match(page, />v2</)
    assert.equal((await numbers('', member)).calls, '3')
    assert.equal((await open(tab('performance'), b)).status, 404)
  })
})
