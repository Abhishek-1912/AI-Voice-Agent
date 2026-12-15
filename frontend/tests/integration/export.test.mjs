// Downloading calls and leads as CSV files.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, b, member
before(
  async () => {
    t = await start()
    a = await t.business('files')
    b = await t.business('other')
    member = await t.person('reader')
    await t.db.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, [a.id, member.userId])
    member.cookie = `${member.cookie}; org=${a.id}`
    await t.db.query(`insert into leads (workspace_id, name, phone, interest) values ($1, 'Ravi Kumar', '+919876543210', '=1+1'), ($1, 'Rao, K.', '+919800000001', null), ($2, 'Secret Person', '+919800000002', null)`, [a.id, b.id])
    await t.savedCall(a, { state: 'COMPLETED', contact: 'Sita', phone: '+919811111111' })
    await t.savedCall(b, { state: 'COMPLETED', contact: 'Hidden Caller', phone: '+919822222222' })
    await t.db.query(`update calls set transcript = '[{"speaker":"Caller","text":"secret words","t":"0:01"}]' where workspace_id = $1`, [a.id])
  },
  { timeout: 120_000 },
)
after(() => t.stop())

const get = (who, path) => t.request(path, { cookie: who?.cookie })

describe('CSV downloads', { timeout: 200_000 }, () => {
  test('the leads file holds this business only, as a download', async () => {
    const answer = await get(a, '/api/export/leads')
    assert.equal(answer.status, 200)
    const raw = await fetch('http://localhost:3100/api/export/leads', { headers: { Cookie: a.cookie } })
    const { headers } = raw
    // The mark that makes Excel read Telugu and Hindi correctly. Reading as text removes it, so look at the bytes.
    assert.deepEqual([...new Uint8Array(await raw.arrayBuffer()).slice(0, 3)], [0xef, 0xbb, 0xbf])
    assert.match(headers.get('content-type'), /^text\/csv/)
    assert.match(headers.get('content-disposition'), /^attachment; filename="leads-\d{4}-\d{2}-\d{2}\.csv"$/)
    assert.equal(headers.get('cache-control'), 'no-store')
    assert.match(answer.text, /^Name,Phone,/)
    assert.match(answer.text, /Ravi Kumar,\+919876543210/)
    assert.match(answer.text, /"Rao, K\."/)
    assert.doesNotMatch(answer.text, /Secret Person/)
  })

  test('a cell that would run as a formula is made harmless', async () => {
    assert.match((await get(a, '/api/export/leads')).text, /'=1\+1/)
  })

  test('the calls file has the call list but no words from the call', async () => {
    const answer = await get(a, '/api/export/calls')
    assert.equal(answer.status, 200)
    assert.match(answer.text, /^Date,Contact,Phone,/)
    assert.match(answer.text, /Sita,\+919811111111/)
    assert.doesNotMatch(answer.text, /Hidden Caller|secret words/)
  })

  test('only an owner or admin may download, and only when signed in', async () => {
    for (const path of ['/api/export/leads', '/api/export/calls']) {
      assert.equal((await get(member, path)).status, 403)
      assert.equal((await get(undefined, path)).status, 307)
    }
  })

  test('each download is recorded without the contents', async () => {
    const rows = await t.rows(`select action, detail from activity where workspace_id = $1 and action like 'Downloaded%' order by id`, [a.id])
    assert.deepEqual(rows, [
      { action: 'Downloaded leads as a CSV file', detail: '2 rows' },
      { action: 'Downloaded leads as a CSV file', detail: '2 rows' },
      { action: 'Downloaded leads as a CSV file', detail: '2 rows' },
      { action: 'Downloaded calls as a CSV file', detail: '1 row' },
    ])
  })

  test('the buttons show for an owner and not for a member', async () => {
    for (const [page, file] of [['/app/leads', 'leads'], ['/app/calls', 'calls']]) {
      assert.match((await get(a, page)).text, new RegExp(`href="/api/export/${file}"`))
      assert.doesNotMatch((await get(member, page)).text, /\/api\/export\//)
    }
  })
})
