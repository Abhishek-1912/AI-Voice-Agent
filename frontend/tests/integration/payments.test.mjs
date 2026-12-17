// Online payments (Razorpay): money reaches a wallet only from the gateway's signed confirmation.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { after, before, describe, test } from 'node:test'
import { start } from './harness.mjs'

let t, a, gateway
const asked = []
before(
  async () => {
    gateway = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        asked.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) })
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: `plink_${asked.length}`, short_url: `https://rzp.io/i/test${asked.length}` }))
      })
    })
    await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve))
    t = await start({
      PAYMENTS: 'test',
      RAZORPAY_KEY_ID: 'rzp_test_abc',
      RAZORPAY_KEY_SECRET: 'test-only-key',
      RAZORPAY_WEBHOOK_SECRET: 'test-only-hook',
      RAZORPAY_API_URL: `http://127.0.0.1:${gateway.address().port}`,
    })
    a = await t.business('alpha')
  },
  { timeout: 120_000 },
)
after(async () => {
  await t.stop()
  gateway.close()
})

const balance = async () => (await t.one('select coalesce(sum(amount_paise), 0)::int as paise from wallet_entries where workspace_id = $1', [a.id])).paise
const form = async () => (await t.forms('/app/billing', a)).find((f) => f.html.includes('name="amount"'))
const paid = (link, paymentId, amount) =>
  JSON.stringify({
    event: 'payment_link.paid',
    payload: { payment_link: { entity: { id: link } }, payment: { entity: { id: paymentId, amount, currency: 'INR', method: 'upi' } } },
  })
const notify = (body, secret = 'test-only-hook') =>
  t.request('/api/payments/razorpay', { method: 'POST', body, headers: { 'X-Razorpay-Signature': createHmac('sha256', secret).update(body).digest('hex') } })

describe('online payments', { timeout: 300_000 }, () => {
  test('asking to add money makes a payment page at the gateway and changes no balance', async () => {
    assert.ok((await t.request('/app/billing', { cookie: a.cookie })).text.includes('TEST MODE'))
    await t.submit(await form(), a, { amount: '20' })
    await t.submit(await form(), a, { amount: '999999999' })
    assert.equal(asked.length, 0)
    await t.submit(await form(), a, { amount: '500' })
    assert.equal(asked.length, 1)
    assert.deepEqual([asked[0].url, asked[0].body.amount, asked[0].body.currency], ['/v1/payment_links', 50000, 'INR'])
    assert.equal(asked[0].auth, `Basic ${Buffer.from('rzp_test_abc:test-only-key').toString('base64')}`)
    const order = await t.one('select workspace_id, amount_paise, link_id, paid_at from payment_orders')
    assert.deepEqual(order, { workspace_id: a.id, amount_paise: 50000, link_id: 'plink_1', paid_at: null })
    assert.equal(await balance(), 10000)
  })

  test('only a correctly signed confirmation of the right amount adds money, and only once', async () => {
    assert.equal((await notify(paid('plink_1', 'pay_1', 50000), 'wrong')).status, 403)
    assert.equal((await notify(paid('plink_1', 'pay_1', 100))).status, 200)
    assert.equal((await notify(paid('plink_unknown', 'pay_1', 50000))).status, 200)
    assert.equal(await balance(), 10000)

    assert.equal((await notify(paid('plink_1', 'pay_1', 50000))).status, 200)
    assert.equal((await notify(paid('plink_1', 'pay_1', 50000))).status, 200)
    assert.equal(await balance(), 60000)
    const saved = await t.rows('select amount_paise, method, provider, provider_payment_id from payments')
    assert.deepEqual(saved, [{ amount_paise: 50000, method: 'upi', provider: 'razorpay_test', provider_payment_id: 'pay_1' }])
    assert.ok((await t.one('select paid_at from payment_orders')).paid_at)
  })

  test('test money is never counted as revenue', async () => {
    const { rows } = await t.db.query(`select coalesce(sum(amount_paise), 0)::int as paise from payments where voided_at is null and provider <> 'razorpay_test'`)
    assert.equal(rows[0].paise, 0)
  })
})
