import { and, eq, gte, inArray, ne } from 'drizzle-orm'
import { fail } from '@/lib/api'
import { createCall } from '@/lib/calls'
import { isFinished, statusFor } from '@/lib/call-state'
import { db } from '@/lib/db'
import { aiCallers, appointments, calls, leads, workspaces } from '@/lib/db/schema'
import { clockTime, closedDayNames } from '@/lib/hours'
import { log } from '@/lib/log'
import { languageCodes, type CallerLanguage } from '@/lib/templates'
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
    return await offer(workspace.id, body)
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
    Response.json({ transcript: call.transcript, done, state: call.state, summary: done ? call.summary : '' })
  if (isFinished(call.state!)) return saved(call.processing === 'done')
  // Still running: show the lines as they are heard.
  const response = await voice(`/live/transcript/${call.sessionId}`)
  if (!response.ok) return saved(false)
  const live: { lines: Call['transcript'] } = await response.json()
  return Response.json({ transcript: live.lines, done: false, state: call.state, summary: '' })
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

async function offer(workspaceId: number, body: Record<string, unknown>) {
  const callerId = Number(body.callerId)
  const [caller] = Number.isInteger(callerId)
    ? await db.select().from(aiCallers).where(and(eq(aiCallers.id, callerId), eq(aiCallers.workspaceId, workspaceId)))
    : []
  if (!caller) return fail('AI caller not found', 404)

  let lead: typeof leads.$inferSelect | undefined
  if (body.leadId !== undefined) {
    const leadId = Number(body.leadId)
    if (!Number.isInteger(leadId) || leadId <= 0) return fail('Lead not found', 404)
    ;[lead] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId)))
    if (!lead) return fail('Lead not found', 404)
    if (lead.consent !== 'Verified' || lead.stage === 'Do Not Contact') return fail('This lead cannot be called', 403)
  }

  const [business] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId))
  const booked = await db
    .select({ startsAt: appointments.startsAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.workspaceId, workspaceId),
        ne(appointments.status, 'Cancelled'),
        gte(appointments.startsAt, new Date(Date.now() - 3_600_000)),
      ),
    )
    .orderBy(appointments.startsAt)
    .limit(500)
  const facts = [
    `Business name: ${business.name}`,
    `Working hours: ${clockTime(business.opens)} to ${clockTime(business.closes)}`,
    `Weekly holiday: ${closedDayNames(business.closedDays).join(', ') || 'none, open all days'}`,
    business.address && `Address: ${business.address}`,
    business.fees && `Fees and prices: ${business.fees}`,
    business.info && `Other: ${business.info}`,
  ]
    .filter(Boolean)
    .join('\n')
  const collect = caller.collect ? `\nDetails to collect: ${caller.collect}` : ''
  const about = lead ? `\nYou are calling ${lead.name} back about their enquiry${lead.interest ? ` on: ${lead.interest}` : ''}.` : ''

  const created = await createCall(business, {
    leadId: lead?.id,
    aiCallerId: caller.id,
    contact: lead?.name ?? 'Browser test',
    phone: lead?.phone ?? '—',
    direction: lead ? 'Outbound' : 'Inbound',
    agent: caller.name,
    language: caller.language,
    campaign: 'Browser test',
  })
  if (!created.ok) return fail(created.error, 429)
  const { call, limits } = created

  const response = await voice('/live/offer', {
    method: 'POST',
    body: {
      sdp: body.sdp,
      type: 'offer',
      sessionId: call.sessionId,
      workspaceId,
      callId: call.id,
      maxConcurrent: limits.orgConcurrent,
      maxSeconds: call.maxSeconds,
      language: languageCodes[caller.language as CallerLanguage],
      greeting: caller.greeting,
      instructions: `${caller.instructions}${collect}${about}\n\nBusiness information. Answer the caller's questions from this and never guess beyond it:\n${facts}`,
      opens: business.opens,
      closes: business.closes,
      closedDays: business.closedDays,
      booked: booked.map((a) => a.startsAt.toISOString()),
    },
  }).catch(() => null)

  if (!response?.ok) {
    log('warn', 'call.not_started', { callId: call.id, workspaceId, status: response?.status ?? 'unreachable' })
    await db
      .update(calls)
      .set({ state: 'FAILED', status: statusFor('FAILED'), stateReason: 'could not start', processing: 'done', summary: 'The call did not start.' })
      .where(eq(calls.id, call.id))
    if (response?.status === 429) {
      const { detail } = await response.json().catch(() => ({ detail: '' }))
      return fail(detail === 'day' ? 'You reached the number of calls allowed today.' : 'All lines are busy. Try again in a few minutes.', 429)
    }
    return fail('Could not start the call. Check that the voice service is running (start.sh).', 502)
  }
  const answer = await response.json()
  // Deletion may have been requested while the voice service was answering.
  const [now] = await db.select({ deleting: workspaces.deletionRequestedAt }).from(workspaces).where(eq(workspaces.id, workspaceId))
  if (now?.deleting) {
    await voice(`/live/stop/${call.sessionId}`, { method: 'POST', body: {} }).catch(() => null)
    return fail('This business is being deleted.', 409)
  }
  await db
    .update(calls)
    .set({ state: 'RINGING', status: statusFor('RINGING') })
    .where(and(eq(calls.id, call.id), eq(calls.state, 'CREATED')))
  return Response.json({ callId: call.id, sdp: answer.sdp, type: answer.type })
}
