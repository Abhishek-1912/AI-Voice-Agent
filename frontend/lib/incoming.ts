import 'server-only'
import { channelAgent } from '@/lib/agents/channels'
import { startAgentCall } from '@/lib/agents/runtime'
import { pool } from '@/lib/db'
import { normalizeNumber } from '@/lib/phone-number'
import { findNumber } from '@/lib/phone-numbers'

export type Incoming =
  | { accept: true; callId: number; sdp: string; type: string; url?: string }
  | { accept: false; reason: 'unknown_number' | 'paused' | 'no_agent' | 'wallet' | 'busy' | 'unavailable'; message: string; status: number }

const no = (reason: Extract<Incoming, { accept: false }>['reason'], message: string, status = 200): Incoming => ({ accept: false, reason, message, status })

/**
 * Someone calls a business number: finds the business, its phone AI employee and starts the call, charged like any other.
 * Plivo reaches this through /api/telephony/plivo/answer and gets an address to stream the audio to (`stream`).
 * A company that speaks WebRTC uses /api/telephony/incoming. The practice call in the browser uses it too, with no company in between.
 */
export async function answerIncoming(input: { to: string; from: string; sdp?: unknown; stream?: boolean; practice: boolean; workspaceId?: number }): Promise<Incoming> {
  const to = normalizeNumber(input.to)
  const row = to ? await findNumber(to) : undefined
  // A practice call may only use the caller's own business's number.
  if (!row || (input.workspaceId !== undefined && row.workspaceId !== input.workspaceId)) return no('unknown_number', 'This number is not in use.')
  if (row.status !== 'active') return no('paused', 'This number is not taking calls now.')
  const agentId = await channelAgent(pool, row.workspaceId, 'phone')
  if (agentId === undefined) return no('no_agent', 'No AI employee answers this number yet.')
  const started = await startAgentCall({
    workspaceId: row.workspaceId,
    role: 'member',
    agentId,
    use: 'published',
    channel: 'phone',
    incoming: { from: input.from, practice: input.practice },
    offer: input.stream ? undefined : { sdp: input.sdp },
  })
  if (started.ok) return { accept: true, callId: started.callId, sdp: started.sdp, type: started.type, url: started.url }
  if (started.status === 429) return /wallet/i.test(started.error) ? no('wallet', started.error) : no('busy', started.error)
  if (started.status === 409 || started.status === 404 || started.status === 403) return no('no_agent', started.error)
  return no('unavailable', started.error, started.status)
}
