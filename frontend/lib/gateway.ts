// Razorpay's hosted payment page. No card or bank detail ever reaches this app.
import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { pool } from '@/lib/db'
import { log } from '@/lib/log'
import { paymentMode } from '@/lib/payment-mode'

export const MIN_TOP_UP_PAISE = 100 * 100
export const MAX_TOP_UP_PAISE = 100_000 * 100
const MAX_PER_DAY = 20

export const payments = () => paymentMode(process.env)

/** Makes a payment page and returns its address. */
export async function paymentLink(workspaceId: number, userId: string, paise: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const {
    rows: [{ n }],
  } = await pool.query<{ n: number }>(`select count(*)::int as n from payment_orders where workspace_id = $1 and created_at > now() - interval '1 day'`, [workspaceId])
  if (n >= MAX_PER_DAY) return { ok: false, error: 'Too many payment pages today. Try again tomorrow.' }
  const {
    rows: [order],
  } = await pool.query<{ id: number }>('insert into payment_orders (workspace_id, amount_paise, created_by) values ($1, $2, $3) returning id', [workspaceId, paise, userId])
  try {
    const answer = await fetch(`${process.env.RAZORPAY_API_URL || 'https://api.razorpay.com'}/v1/payment_links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
      },
      body: JSON.stringify({
        amount: paise,
        currency: 'INR',
        reference_id: `topup-${order.id}`,
        description: 'UpliftCalls wallet',
        callback_url: `${process.env.BETTER_AUTH_URL}/app/billing`,
        callback_method: 'get',
      }),
      signal: AbortSignal.timeout(15_000),
    })
    const link = (await answer.json()) as { id?: string; short_url?: string }
    if (!answer.ok || !link.id || !link.short_url?.startsWith('https://')) throw new Error(`answered ${answer.status}`)
    await pool.query('update payment_orders set link_id = $2 where id = $1', [order.id, link.id])
    return { ok: true, url: link.short_url }
  } catch (error) {
    log('error', 'payment.link_failed', { workspaceId, reason: (error as Error).name })
    return { ok: false, error: 'The payment service did not answer. Try again.' }
  }
}

export function signedByGateway(raw: string, signature: string) {
  const expected = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET ?? '').update(raw).digest('hex')
  return signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
}

const methods: Record<string, string> = { upi: 'upi', card: 'card', netbanking: 'bank' }

type Paid = { linkId: string; paymentId: string; paise: number; currency: string; method: string }

/** Adds the money to the wallet, once, when the link and the amount are the ones we asked for. */
export async function settlePayment(paid: Paid) {
  const provider = payments() === 'live' ? 'razorpay' : 'razorpay_test'
  const client = await pool.connect()
  try {
    await client.query('begin')
    const {
      rows: [order],
    } = await client.query<{ id: number; workspaceId: number; paise: number }>(
      `select o.id, o.workspace_id as "workspaceId", o.amount_paise as paise from payment_orders o
       join workspaces w on w.id = o.workspace_id where o.link_id = $1 for update of o`,
      [paid.linkId],
    )
    if (!order || order.paise !== paid.paise || paid.currency !== 'INR') {
      log('warn', 'payment.not_matched', { orderId: order?.id })
    } else {
      const {
        rows: [saved],
      } = await client.query<{ id: number }>(
        `insert into payments (workspace_id, amount_paise, paid_on, method, reference, provider, provider_payment_id)
         values ($1, $2, (now() at time zone 'Asia/Kolkata')::date, $3, $4, $5, $4) on conflict (provider, provider_payment_id) do nothing returning id`,
        [order.workspaceId, order.paise, methods[paid.method] ?? 'other', paid.paymentId, provider],
      )
      if (saved) {
        await client.query(`insert into wallet_entries (workspace_id, amount_paise, kind, ref, note) values ($1, $2, 'payment', $3, $4)`, [
          order.workspaceId,
          order.paise,
          String(saved.id),
          provider === 'razorpay' ? '' : 'TEST MODE',
        ])
        await client.query('update payment_orders set paid_at = now() where id = $1', [order.id])
      }
    }
    await client.query('commit')
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}
