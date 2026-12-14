import 'server-only'
import { and, eq, gte, ne } from 'drizzle-orm'
import { statusFor } from '@/lib/call-state'
import { createCall } from '@/lib/calls'
import { db, pool } from '@/lib/db'
import { agentVersions, aiCallers, appointments, calls, leads, workspaces } from '@/lib/db/schema'
import { log } from '@/lib/log'
import { can } from '@/lib/permissions'
import { voice } from '@/lib/voice'
import { withKnowledge } from './knowledge'

export type StartCall = {
  workspaceId: number
  role: string
  agentId: number
  /** 'draft' tries out unpublished changes. */
  use: 'published' | 'draft'
  channel: 'browser' | 'phone'
  /** Set for a call to a lead. A call without one is a test. */
  leadId?: number
  offer: { sdp: unknown }
}
export type Started = { ok: true; callId: number; sdp: string; type: string } | { ok: false; status: number; error: string }

const refused = (status: number, error: string): Started => ({ ok: false, status, error })

/** Starts a call with one AI employee, for any channel: picks its settings, the business's facts and the limits. */
export async function startAgentCall(input: StartCall): Promise<Started> {
  const { workspaceId, agentId, use, leadId } = input
  const [found] = await db
    .select({ agent: aiCallers, version: agentVersions })
    .from(aiCallers)
    .leftJoin(agentVersions, eq(agentVersions.id, aiCallers.publishedVersionId))
    .where(and(eq(aiCallers.id, agentId), eq(aiCallers.workspaceId, workspaceId)))
  if (!found) return refused(404, 'AI employee not found')
  const { agent, version } = found

  let lead: typeof leads.$inferSelect | undefined
  if (leadId !== undefined) {
    ;[lead] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId)))
    if (!lead) return refused(404, 'Lead not found')
    if (lead.consent !== 'Verified' || lead.stage === 'Do Not Contact') return refused(403, 'This lead cannot be called')
  }

  if (agent.status === 'archived') return refused(409, 'This AI employee is archived.')
  if (use === 'draft') {
    if (!can(input.role, 'callers.edit')) return refused(403, 'Only an owner or admin can try a draft.')
    if (lead) return refused(409, 'A draft cannot call a lead. Publish it first.')
  } else if (!version) return refused(409, 'Publish this AI employee before using it.')
  else if (lead && agent.status !== 'published') return refused(409, 'This AI employee is paused.')
  const config = use === 'draft' ? await withKnowledge(pool, workspaceId, agent.draft) : version!.config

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

  const created = await createCall(
    business,
    {
      leadId: lead?.id,
      aiCallerId: agent.id,
      agentVersionId: use === 'draft' ? null : version!.id,
      agentVersion: use === 'draft' ? 'draft' : `v${version!.number}`,
      channel: input.channel,
      isTest: !lead,
      contact: lead?.name ?? 'Browser test',
      phone: lead?.phone ?? '—',
      direction: lead ? 'Outbound' : 'Inbound',
      agent: config.name,
      language: config.language,
      campaign: 'Browser test',
    },
    config.maxCallSeconds,
  )
  if (!created.ok) return refused(429, created.error)
  const { call, limits } = created

  const { name, address, fees, info, opens, closes, closedDays } = business
  const response = await voice('/live/offer', {
    method: 'POST',
    body: {
      sdp: input.offer.sdp,
      type: 'offer',
      sessionId: call.sessionId,
      workspaceId,
      callId: call.id,
      maxConcurrent: limits.orgConcurrent,
      maxSeconds: call.maxSeconds,
      agent: config,
      business: { name, address, fees, info, opens, closes, closedDays },
      context: { leadName: lead?.name ?? '', leadInterest: lead?.interest ?? '', booked: booked.map((a) => a.startsAt.toISOString()) },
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
      return refused(429, detail === 'day' ? 'You reached the number of calls allowed today.' : 'All lines are busy. Try again in a few minutes.')
    }
    return refused(502, 'Could not start the call. Check that the voice service is running (start.sh).')
  }
  const answer = await response.json()
  // Deletion may have been requested while the voice service was answering.
  const [now] = await db.select({ deleting: workspaces.deletionRequestedAt }).from(workspaces).where(eq(workspaces.id, workspaceId))
  if (now?.deleting) {
    await voice(`/live/stop/${call.sessionId}`, { method: 'POST', body: {} }).catch(() => null)
    return refused(409, 'This business is being deleted.')
  }
  await db
    .update(calls)
    .set({ state: 'RINGING', status: statusFor('RINGING') })
    .where(and(eq(calls.id, call.id), eq(calls.state, 'CREATED')))
  return { ok: true, callId: call.id, sdp: answer.sdp, type: answer.type }
}
