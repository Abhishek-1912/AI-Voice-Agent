import 'server-only'
import { PRACTICE_CAMPAIGN } from '@/lib/money'
import { OUTBOUND_ENABLED } from '@/lib/outbound'
import { BLOCKED, isSuppressed } from '@/lib/suppression'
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
  /** Set for someone calling in on a business number. 'practice' calls are made from the browser, without a phone company. */
  incoming?: { from: string; practice: boolean }
  /** The browser's WebRTC offer. Left out when a phone company streams the audio to an address we give it. */
  offer?: { sdp: unknown }
}
export type Started = { ok: true; callId: number; sdp: string; type: string; url?: string } | { ok: false; status: number; error: string }

const refused = (status: number, error: string): Started => ({ ok: false, status, error })

type Found = { agent: typeof aiCallers.$inferSelect; version: typeof agentVersions.$inferSelect | null }

/** One AI employee of this business with its live version. */
export async function agentFor(workspaceId: number, agentId: number): Promise<Found | undefined> {
  const [found] = await db
    .select({ agent: aiCallers, version: agentVersions })
    .from(aiCallers)
    .leftJoin(agentVersions, eq(agentVersions.id, aiCallers.publishedVersionId))
    .where(and(eq(aiCallers.id, agentId), eq(aiCallers.workspaceId, workspaceId)))
  return found
}

/** The settings a call or a test runs with, or why this person cannot have them. */
export async function settingsFor({ agent, version }: Found, role: string, use: 'published' | 'draft') {
  const no = (status: number, error: string) => ({ ok: false as const, status, error })
  if (agent.status === 'archived') return no(409, 'This AI employee is archived.')
  if (use === 'draft') {
    if (!can(role, 'callers.edit')) return no(403, 'Only an owner or admin can try a draft.')
    return { ok: true as const, config: await withKnowledge(pool, agent.workspaceId, agent.draft) }
  }
  if (!version) return no(409, 'Publish this AI employee before using it.')
  return { ok: true as const, config: version.config }
}

/** What the voice service is told about the business and its diary. */
export async function factsOf(workspaceId: number) {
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
  const { name, address, fees, info, opens, closes, closedDays } = business
  return { business, facts: { name, address, fees, info, opens, closes, closedDays }, booked: booked.map((a) => a.startsAt.toISOString()) }
}

/** Starts a call with one AI employee, for any channel: picks its settings, the business's facts and the limits. */
export async function startAgentCall(input: StartCall): Promise<Started> {
  const { workspaceId, agentId, use, leadId } = input
  const found = await agentFor(workspaceId, agentId)
  if (!found) return refused(404, 'AI employee not found')
  const { agent, version } = found

  // A phone call that is not someone ringing in would be an outbound call. That is not switched on (lib/outbound.ts).
  if (input.channel === 'phone' && !input.incoming && !OUTBOUND_ENABLED) return refused(403, 'Outbound phone calling is not switched on.')

  let lead: typeof leads.$inferSelect | undefined
  if (leadId !== undefined) {
    ;[lead] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId)))
    if (!lead) return refused(404, 'Lead not found')
    if (await isSuppressed(pool, workspaceId, lead.phone)) return refused(403, BLOCKED)
    if (lead.consent !== 'Verified' || lead.stage === 'Do Not Contact') return refused(403, 'This lead cannot be called')
  }

  if (use === 'draft' && lead && can(input.role, 'callers.edit')) return refused(409, 'A draft cannot call a lead. Publish it first.')
  const chosen = await settingsFor(found, input.role, use)
  if (!chosen.ok) return refused(chosen.status, chosen.error)
  const { config } = chosen
  if ((lead || input.incoming) && use === 'published' && agent.status !== 'published') return refused(409, 'This AI employee is paused.')

  const { business, facts, booked } = await factsOf(workspaceId)

  const created = await createCall(
    business,
    {
      leadId: lead?.id,
      aiCallerId: agent.id,
      agentVersionId: use === 'draft' ? null : version!.id,
      agentVersion: use === 'draft' ? 'draft' : `v${version!.number}`,
      channel: input.channel,
      // Anything played in a browser is a simulation, also when it is about a real lead. No phone rang.
      isTest: input.incoming ? input.incoming.practice : input.channel === 'browser',
      contact: lead?.name ?? (input.incoming ? 'Caller' : 'Browser test'),
      phone: lead?.phone ?? input.incoming?.from ?? '—',
      direction: lead ? 'Outbound' : 'Inbound',
      agent: config.name,
      language: config.language,
      campaign: input.incoming ? (input.incoming.practice ? PRACTICE_CAMPAIGN : 'Incoming call') : 'Browser test',
    },
    config.maxCallSeconds,
  )
  if (!created.ok) return refused(429, created.error)
  const { call, limits } = created

  const response = await voice(input.offer ? '/live/offer' : '/live/phone', {
    method: 'POST',
    body: {
      ...(input.offer && { sdp: input.offer.sdp, type: 'offer' }),
      sessionId: call.sessionId,
      workspaceId,
      callId: call.id,
      maxConcurrent: limits.orgConcurrent,
      maxSeconds: call.maxSeconds,
      agent: config,
      business: facts,
      context: { leadName: lead?.name ?? '', leadInterest: lead?.interest ?? '', booked },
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
  return { ok: true, callId: call.id, sdp: answer.sdp ?? '', type: answer.type ?? '', url: answer.url }
}
