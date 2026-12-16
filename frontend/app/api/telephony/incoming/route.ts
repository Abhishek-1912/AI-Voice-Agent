import { fail } from '@/lib/api'
import { answerIncoming } from '@/lib/incoming'
import { log } from '@/lib/log'
import { validSignature } from '@/lib/phone-number'

// Where a phone company says "someone is calling this number". It signs the exact body with the secret we gave it.
// Until a real company is connected, only the practice call in the browser uses the same answer.
export async function POST(request: Request) {
  const raw = await request.text()
  if (raw.length > 200_000) return fail('Too large', 413)
  if (!validSignature(process.env.TELEPHONY_SECRET ?? '', raw, request.headers.get('x-telephony-signature'))) return fail('Not allowed', 403)
  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw) ?? {}
  } catch {
    return fail('Bad request', 400)
  }
  if (typeof body.to !== 'string' || typeof body.from !== 'string' || !body.from.trim() || body.from.length > 40 || typeof body.sdp !== 'string')
    return fail('Bad request', 400)
  try {
    const answer = await answerIncoming({ to: body.to, from: body.from.trim(), sdp: body.sdp, practice: false })
    if (!answer.accept) log('info', 'telephony.refused', { reason: answer.reason })
    return Response.json(answer.accept ? answer : { accept: false, reason: answer.reason, message: answer.message }, { status: answer.accept ? 200 : answer.status })
  } catch (error) {
    log('error', 'telephony.failed', { error })
    return fail('The call failed', 503)
  }
}
