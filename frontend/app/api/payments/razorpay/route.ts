// Razorpay tells us here that a payment link was paid. Only its signature is trusted.
import { fail } from '@/lib/api'
import { payments, settlePayment, signedByGateway } from '@/lib/gateway'

export async function POST(request: Request) {
  if (!payments()) return fail('Not found', 404)
  const raw = await request.text()
  if (raw.length > 100_000 || !signedByGateway(raw, request.headers.get('x-razorpay-signature') ?? '')) return fail('Not allowed', 403)
  let body
  try {
    body = JSON.parse(raw)
  } catch {
    return fail('Bad request', 400)
  }
  const link = body?.payload?.payment_link?.entity
  const payment = body?.payload?.payment?.entity
  if (body?.event === 'payment_link.paid' && typeof link?.id === 'string' && typeof payment?.id === 'string' && Number.isInteger(payment.amount))
    await settlePayment({ linkId: link.id, paymentId: payment.id, paise: payment.amount, currency: String(payment.currency), method: String(payment.method) })
  return Response.json({ received: true })
}
