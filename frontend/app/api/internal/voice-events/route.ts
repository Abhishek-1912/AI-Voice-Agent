import { fail } from '@/lib/api'
import { purgeDueBusinesses } from '@/lib/business-deletion'
import { applyVoiceEvent, reapStaleCalls, type VoiceEvent } from '@/lib/calls'
import { callStates, isFinished } from '@/lib/call-state'
import { kickJobs } from '@/lib/jobs'
import { applyRetention } from '@/lib/retention'
import { fromVoiceService } from '@/lib/voice'

const isLine = (line: unknown) => {
  const l = line as { speaker?: unknown; text?: unknown; t?: unknown }
  return (l?.speaker === 'AI' || l?.speaker === 'Caller') && typeof l.text === 'string' && typeof l.t === 'string'
}

function isEvent(body: Record<string, unknown>): body is VoiceEvent & Record<string, unknown> {
  return (
    (body.type === 'started' || body.type === 'ended') &&
    typeof body.sessionId === 'string' &&
    Number.isInteger(body.callId) &&
    Number.isInteger(body.workspaceId) &&
    (callStates as readonly unknown[]).includes(body.state) &&
    (body.type === 'started' || isFinished(body.state as string)) &&
    typeof body.reason === 'string' &&
    Number.isFinite(body.seconds) &&
    (body.startedAt === null || !Number.isNaN(Date.parse(String(body.startedAt)))) &&
    (body.slot === null || !Number.isNaN(Date.parse(String(body.slot)))) &&
    // A voice service from before handoffs sends neither.
    (body.handoff === undefined || typeof body.handoff === 'string') &&
    (body.handoffAt === undefined || body.handoffAt === null || !Number.isNaN(Date.parse(String(body.handoffAt)))) &&
    Array.isArray(body.lines) &&
    body.lines.every(isLine)
  )
}

// Only the voice service calls this, with the shared secret.
export async function POST(request: Request) {
  if (!fromVoiceService(request)) return fail('Not allowed', 403)
  const raw = await request.text()
  if (raw.length > 2_000_000) return fail('Too large', 413)
  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw)
  } catch {
    return fail('Bad request', 400)
  }
  if (body?.type === 'maintenance') {
    await reapStaleCalls()
    await applyRetention()
    await purgeDueBusinesses()
    kickJobs()
    return Response.json({ ok: true })
  }
  if (!body || !isEvent(body)) return fail('Bad request', 400)
  const status = await applyVoiceEvent(body)
  return Response.json({ ok: status === 200 }, { status })
}
