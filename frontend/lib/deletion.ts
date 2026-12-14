import 'server-only'
import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { aiCallers, appointments, calls, leads, pendingDeletions } from '@/lib/db/schema'
import { activeStates } from '@/lib/call-state'
import { voice } from '@/lib/voice'

export type Deleted = 'deleted' | 'missing' | 'busy' | 'not-archived'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
const running = (state: string | null) => (activeStates as readonly string[]).includes(state ?? '')

/** Remembers which recordings must go, so a voice service that is off cannot keep them for ever. */
async function queueRecordings(tx: Tx, sessionIds: (string | null)[]) {
  const rows = sessionIds.filter((id): id is string => id !== null).map((sessionId) => ({ sessionId }))
  if (rows.length) await tx.insert(pendingDeletions).values(rows).onConflictDoNothing()
}

export async function removeQueuedRecordings() {
  const started = new Date()
  // Each is tried once per run, the longest waiting first, so one that cannot be done holds up nothing.
  const due = or(isNull(pendingDeletions.lastTriedAt), lt(pendingDeletions.lastTriedAt, started))
  for (;;) {
    const queued = await db
      .select()
      .from(pendingDeletions)
      .where(due)
      .orderBy(sql`${pendingDeletions.lastTriedAt} asc nulls first`, pendingDeletions.createdAt)
      .limit(200)
    if (!queued.length) return
    for (const { sessionId } of queued) {
      const mine = eq(pendingDeletions.sessionId, sessionId)
      // Noted before asking, so one that never answers does not stay first in line.
      await db.update(pendingDeletions).set({ attempts: sql`${pendingDeletions.attempts} + 1`, lastTriedAt: new Date() }).where(mine)
      try {
        const response = await voice(`/live/recording/${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
        if (response.ok) await db.delete(pendingDeletions).where(mine)
      } catch {
        return // The voice service is off. The hourly clean-up tries again.
      }
    }
  }
}

async function done(result: Deleted) {
  if (result === 'deleted') await removeQueuedRecordings()
  return result
}

export async function deleteCall(workspaceId: number, id: number) {
  return done(
    await db.transaction(async (tx): Promise<Deleted> => {
      const mine = and(eq(calls.id, id), eq(calls.workspaceId, workspaceId))
      const [call] = await tx.select().from(calls).where(mine).for('update')
      if (!call) return 'missing'
      if (running(call.state)) return 'busy'
      await queueRecordings(tx, [call.sessionId])
      // The booking itself stays in the diary; only its link to the call goes.
      if (call.sessionId)
        await tx
          .update(appointments)
          .set({ sessionId: null })
          .where(and(eq(appointments.workspaceId, workspaceId), eq(appointments.sessionId, call.sessionId)))
      await tx.delete(calls).where(mine)
      return 'deleted'
    }),
  )
}

export async function deleteRecording(workspaceId: number, id: number) {
  return done(
    await db.transaction(async (tx): Promise<Deleted> => {
      const mine = and(eq(calls.id, id), eq(calls.workspaceId, workspaceId))
      const [call] = await tx.select().from(calls).where(mine).for('update')
      if (!call?.sessionId || call.recordingDeletedAt) return 'missing'
      if (running(call.state)) return 'busy'
      await queueRecordings(tx, [call.sessionId])
      await tx.update(calls).set({ recordingDeletedAt: new Date() }).where(mine)
      return 'deleted'
    }),
  )
}

/** A person's lead, their calls (with transcripts and recordings) and their appointments. */
export async function deleteLead(workspaceId: number, id: number) {
  return done(
    await db.transaction(async (tx): Promise<Deleted> => {
      const mine = and(eq(leads.id, id), eq(leads.workspaceId, workspaceId))
      const [lead] = await tx.select().from(leads).where(mine).for('update')
      if (!lead) return 'missing'
      const theirs = and(eq(calls.workspaceId, workspaceId), or(eq(calls.leadId, id), eq(calls.phone, lead.phone)))
      const rows = await tx.select().from(calls).where(theirs).for('update')
      if (rows.some((call) => running(call.state))) return 'busy'
      const sessions = rows.map((call) => call.sessionId).filter((s): s is string => s !== null)
      await queueRecordings(tx, sessions)
      await tx
        .delete(appointments)
        .where(
          and(
            eq(appointments.workspaceId, workspaceId),
            sessions.length
              ? or(eq(appointments.phone, lead.phone), inArray(appointments.sessionId, sessions))
              : eq(appointments.phone, lead.phone),
          ),
        )
      await tx.delete(calls).where(theirs)
      await tx.delete(leads).where(mine)
      return 'deleted'
    }),
  )
}

/** Past calls keep the AI employee's name; only its settings are removed. Only an archived one can be removed. */
export async function deleteAiCaller(workspaceId: number, id: number) {
  return db.transaction(async (tx): Promise<Deleted> => {
    const mine = and(eq(aiCallers.id, id), eq(aiCallers.workspaceId, workspaceId))
    const [caller] = await tx.select().from(aiCallers).where(mine).for('update')
    if (!caller) return 'missing'
    if (caller.status !== 'archived') return 'not-archived'
    const live = await tx
      .select({ id: calls.id })
      .from(calls)
      .where(and(eq(calls.aiCallerId, id), inArray(calls.state, [...activeStates])))
    if (live.length) return 'busy'
    await tx.delete(aiCallers).where(mine)
    return 'deleted'
  })
}
