import { fail } from '@/lib/api'
import { answerIncoming } from '@/lib/incoming'
import { log } from '@/lib/log'
import { speak, streamTo, validPlivoSignature } from '@/lib/plivo'

// Plivo asks here what to do with a call to one of our numbers: set this as the application's Answer URL.
// Only incoming calls exist. Nothing here can start a call.
const PATH = '/api/telephony/plivo/answer'
// The caller is never told why: that is the business's own matter.
const SORRY = 'Sorry, we cannot take your call right now. Please try again later.'

const withPlus = (number: string) => (/^\d+$/.test(number) ? `+${number}` : number)

export async function POST(request: Request) {
  const raw = await request.text()
  if (raw.length > 20_000) return fail('Too large', 413)
  const params = [...new URLSearchParams(raw)]
  // The address Plivo was given, not the one a proxy passed on.
  const url = `${(process.env.BETTER_AUTH_URL ?? '').replace(/\/$/, '')}${PATH}`
  const signed = validPlivoSignature(
    process.env.PLIVO_AUTH_TOKEN ?? '',
    url,
    params,
    request.headers.get('x-plivo-signature-v3-nonce'),
    request.headers.get('x-plivo-signature-v3'),
  )
  if (!signed) return fail('Not allowed', 403)
  const sent = new Map(params)
  const to = withPlus(sent.get('To') ?? '')
  const from = withPlus((sent.get('From') ?? '').trim()).slice(0, 40)
  if (!to || !from) return fail('Bad request', 400)
  try {
    const answer = await answerIncoming({ to, from, practice: false, stream: true })
    if (answer.accept && answer.url) return streamTo(answer.url)
    log('info', 'telephony.refused', { reason: answer.accept ? 'unavailable' : answer.reason })
  } catch (error) {
    log('error', 'telephony.failed', { error })
  }
  return speak(SORRY)
}
