import { redact, redactLines } from '@/lib/redact'
import { and, eq, inArray } from 'drizzle-orm'
import { startAgentCall } from '@/lib/agents/runtime'
import { fail } from '@/lib/api'
import { isFinished, statusFor } from '@/lib/call-state'
import { db } from '@/lib/db'
import { answerIncoming } from '@/lib/incoming'
import { calls } from '@/lib/db/schema'
import { log } from '@/lib/log'
import { voice } from '@/lib/voice'
import { requireWorkspace } from '@/lib/workspace'

/**
 * The browser starts a call, shows it, and can ask to end it. It does not decide anything about it:
 * the voice service reports when the call started, how long it lasted and what was said.
 */
export async function POST(request: Request) {
  const workspace = await requireWorkspace()
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('Not allowed', 415)
  const raw = await request.text()
  if (raw.length > 120_000) return fail('Too large', 413)
  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw) ?? {}
  } catch {
    return fail('Bad request', 400)
  }

  try {
    if (body.action === 'sync' || body.action === 'end') {
      const callId = Number(body.callId)
      if (!Number.isInteger(callId) || callId <= 0) return fail('Call not found', 404)
      const mine = and(eq(calls.id, callId), eq(calls.workspaceId, workspace.id))
      const [call] = await db.select().from(calls).where(mine)
      if (!call?.sessionId || !call.state) return fail('Call not found', 404)
      return body.action === 'sync' ? sync(call) : end(call)
    }
    if (body.action === 'ice') return await iceServers(workspace.id)
    if (body.action !== 'offer') return fail('Bad request', 400)
    return await offer(workspace.id, workspace.role, body)
  } catch (error) {
    log('error', 'call.request_failed', { workspaceId: workspace.id, error })
    return fail('The call failed. Check that the voice service is running (start.sh).', 503)
  }
}

type Call = typeof calls.$inferSelect

/** How this browser can reach the voice service. TURN passwords expire and are only given to signed-in people. */
async function iceServers(workspaceId: number) {
  const response = await voice(`/live/ice?label=${workspaceId}`, { timeout: 5000 }).catch(() => null)
  return Response.json(response?.ok ? await response.json() : { iceServers: [] }, { headers: { 'Cache-Control': 'private, no-store' } })
}

async function sync(call: Call) {
  const saved = (done: boolean) =>
    Response.json({ transcript: redactLines(call.transcript), done, state: call.state, summary: done ? redact(call.summary) : '' })
  if (isFinished(call.state!)) return saved(call.processing === 'done')
  // Still running: show the lines as they are heard.
  const response = await voice(`/live/transcript/${call.sessionId}`)
  if (!response.ok) return saved(false)
  const live: { lines: Call['transcript'] } = await response.json()
  return Response.json({ transcript: redactLines(live.lines), done: false, state: call.state, summary: '' })
}

async function end(call: Call) {
  if (!isFinished(call.state!)) {
    const response = await voice(`/live/stop/${call.sessionId}`, { method: 'POST', body: {} })
    // The voice service no longer knows the call: nothing will report it, so close it here.
    if (response.status === 404) {
      await db
        .update(calls)
        .set({ state: 'CANCELLED', status: statusFor('CANCELLED'), processing: 'done', summary: 'The call did not connect.' })
        .where(and(eq(calls.id, call.id), inArray(calls.state, ['CREATED', 'QUEUED', 'RINGING'])))
    }
  }
  return Response.json({ ok: true })
}

/** A practice call: the browser plays someone ringing the business's own number. No phone company is involved. */
async function practiceCall(workspaceId: number, body: Record<string, unknown>) {
  const answer = await answerIncoming({ to: String(body.number), from: '+910000000000', sdp: body.sdp, practice: true, workspaceId })
  if (!answer.accept) return fail(answer.message, answer.status === 200 ? 409 : answer.status)
  return Response.json({ callId: answer.callId, sdp: answer.sdp, type: answer.type })
}

async function offer(workspaceId: number, role: string, body: Record<string, unknown>) {
  if (typeof body.number === 'string') return practiceCall(workspaceId, body)
  const agentId = Number(body.callerId)
  if (!Number.isInteger(agentId) || agentId <= 0) return fail('AI employee not found', 404)
  let leadId: number | undefined
  if (body.leadId !== undefined) {
    leadId = Number(body.leadId)
    if (!Number.isInteger(leadId) || leadId <= 0) return fail('Lead not found', 404)
  }
  const use = body.use === 'draft' ? 'draft' : 'published'
  const started = await startAgentCall({ workspaceId, role, agentId, leadId, use, channel: 'browser', offer: { sdp: body.sdp } })
  if (!started.ok) return fail(started.error, started.status)
  return Response.json({ callId: started.callId, sdp: started.sdp, type: started.type })
}
