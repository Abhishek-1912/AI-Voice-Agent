import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, lt, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { aiCallers, appointments, calls, leads, usageEvents, workspaces, type TranscriptLine } from '@/lib/db/schema'
import { activeStates, statusFor, type CallState } from '@/lib/call-state'
import { decide, limitsFrom, type Limits } from '@/lib/limits'
import { voice } from '@/lib/voice'

/** Set when the voice service never reported back. A later report from it still wins. */
const NO_REPORT = 'no report'

type Run = Pick<typeof db, 'execute'>

export async function reapStaleCalls(run: Run = db) {
  await run.execute(sql`
    update calls set state = 'FAILED', status = ${statusFor('FAILED')}, state_reason = ${NO_REPORT},
      outcome = 'Did not finish', summary = 'The call did not finish normally.', processing = 'done', ended_at = now()
    where (state in ('CREATED', 'QUEUED', 'RINGING') and started_at < now() - interval '2 minutes')
       or (state = 'ACTIVE' and started_at < now() - make_interval(secs => max_seconds + 300))`)
}

type NewCall = Pick<typeof calls.$inferInsert, 'leadId' | 'aiCallerId' | 'contact' | 'phone' | 'direction' | 'agent' | 'language' | 'campaign'>

/** Records a new call, if the limits allow one. The server makes the session id; the browser never does. */
export async function createCall(
  business: { id: number; maxConcurrent: number | null; dailyMinutes: number | null },
  values: NewCall,
): Promise<{ ok: true; call: typeof calls.$inferSelect; limits: Limits } | { ok: false; error: string }> {
  const limits = limitsFrom(process.env, business)
  return db.transaction(async (tx) => {
    // One lock for every business: some limits are shared, and two calls must not both take the last line.
    await tx.execute(sql`select pg_advisory_xact_lock(7301)`)
    await reapStaleCalls(tx)
    const { rows: usable } = await tx.execute(sql`select 1 from workspaces where id = ${business.id} and deletion_requested_at is null`)
    if (!usable.length) return { ok: false as const, error: 'This business is being deleted.' }
    const {
      rows: [use],
    } = await tx.execute<{ orgActive: number; totalActive: number; orgSeconds: number; totalSeconds: number; orgCalls: number }>(sql`
      with running as (select workspace_id, max_seconds from calls where state in ('CREATED', 'QUEUED', 'RINGING', 'ACTIVE')),
      used as (
        select workspace_id, seconds from usage_events
        where started_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
      select
        (select count(*) from running where workspace_id = ${business.id})::int as "orgActive",
        (select count(*) from running)::int as "totalActive",
        (coalesce((select sum(seconds) from used where workspace_id = ${business.id}), 0)
          + coalesce((select sum(max_seconds) from running where workspace_id = ${business.id}), 0))::int as "orgSeconds",
        (coalesce((select sum(seconds) from used), 0) + coalesce((select sum(max_seconds) from running), 0))::int as "totalSeconds",
        (select count(*) from used where workspace_id = ${business.id})::int as "orgCalls"`)
    const allowed = decide(limits, use)
    if (!allowed.ok) return allowed
    const [call] = await tx
      .insert(calls)
      .values({
        ...values,
        workspaceId: business.id,
        sessionId: randomUUID(),
        state: 'CREATED',
        status: statusFor('CREATED'),
        maxSeconds: allowed.maxSeconds,
        outcome: 'Test call',
        summary: 'The summary appears when the call ends.',
      })
      .returning()
    return { ok: true as const, call, limits }
  })
}

export type VoiceEvent = {
  type: 'started' | 'ended'
  sessionId: string
  workspaceId: number
  callId: number
  state: CallState
  reason: string
  startedAt: string | null
  seconds: number
  lines: TranscriptLine[]
  slot: string | null
}

/**
 * Saves what the voice service reports and returns the HTTP status to answer with.
 * The same report can arrive many times; it has its effect once. Anything but 2xx or 404 is sent again.
 */
export async function applyVoiceEvent(event: VoiceEvent): Promise<number> {
  const mine = and(eq(calls.id, event.callId), eq(calls.workspaceId, event.workspaceId), eq(calls.sessionId, event.sessionId))
  const [call] = await db.select().from(calls).where(mine)
  if (!call) return 404

  if (event.type === 'started') {
    await db
      .update(calls)
      .set({ state: 'ACTIVE', status: statusFor('ACTIVE') })
      .where(and(mine, inArray(calls.state, ['CREATED', 'QUEUED', 'RINGING'])))
    return 200
  }

  const connected = event.startedAt !== null
  const seconds = connected ? Math.min(Math.max(Math.round(event.seconds), 0), 3600) : 0
  await db.transaction(async (tx) => {
    // For a business waiting to be deleted the minutes are recorded, but nothing more is made from the call.
    const [business] = await tx.select({ deleting: workspaces.deletionRequestedAt }).from(workspaces).where(eq(workspaces.id, event.workspaceId))
    const worthSummarising = !business?.deleting && (event.state === 'COMPLETED' || event.lines.length > 0)
    const saved = await tx
      .update(calls)
      .set({
        state: event.state,
        status: statusFor(event.state),
        stateReason: event.reason,
        durationSec: seconds,
        transcript: event.lines,
        endedAt: new Date(),
        processing: worthSummarising ? 'pending' : 'done',
        ...(worthSummarising
          ? {}
          : business?.deleting
            ? { outcome: 'No summary', summary: 'Not made: the business is being deleted.' }
            : { outcome: 'Not connected', summary: 'The call did not connect.' }),
      })
      .where(and(mine, or(inArray(calls.state, [...activeStates]), eq(calls.stateReason, NO_REPORT))))
      .returning({ id: calls.id })
    if (saved.length && connected) {
      await tx
        .insert(usageEvents)
        .values({
          workspaceId: event.workspaceId,
          sessionId: event.sessionId,
          agent: call.agent,
          seconds,
          startedAt: new Date(event.startedAt!),
        })
        .onConflictDoNothing()
    }
  })
  return afterCall(event)
}

/** Summary, lead note and appointment. Claimed first, so two reports cannot both do it. */
async function afterCall(event: VoiceEvent): Promise<number> {
  const mine = and(eq(calls.id, event.callId), eq(calls.workspaceId, event.workspaceId))
  const [call] = await db
    .update(calls)
    .set({ processing: 'running', processingAttempts: sql`${calls.processingAttempts} + 1`, processingAt: sql`now()` })
    .where(
      and(
        mine,
        or(eq(calls.processing, 'pending'), and(eq(calls.processing, 'running'), lt(calls.processingAt, sql`now() - interval '3 minutes'`))),
      ),
    )
    .returning()
  if (!call) {
    const [other] = await db.select({ processing: calls.processing }).from(calls).where(mine)
    return other?.processing === 'running' ? 503 : 200
  }

  try {
    let result = { outcome: 'No conversation', summary: 'Nothing was said on this call.', fields: [] as { label: string; value: string }[] }
    if (call.transcript.some((line) => line.speaker === 'Caller')) {
      const [caller] = call.aiCallerId
        ? await db.select({ collect: aiCallers.collect }).from(aiCallers).where(eq(aiCallers.id, call.aiCallerId))
        : []
      const response = await voice('/live/summary', {
        method: 'POST',
        body: { transcript: call.transcript, collect: caller?.collect ?? '' },
      }).catch(() => null)
      if (response?.ok) result = await response.json()
      else if (call.processingAttempts < 5) {
        await db.update(calls).set({ processing: 'pending' }).where(mine)
        return 503
      } else result = { outcome: 'No summary', summary: 'A summary could not be made for this call.', fields: [] }
    }

    let booking = ''
    if (event.slot) {
      const said = result.fields.find((f) => /name/i.test(f.label))?.value
      await db
        .insert(appointments)
        .values({
          workspaceId: call.workspaceId,
          sessionId: call.sessionId,
          name: call.leadId ? call.contact : said || 'Name not given',
          phone: call.phone,
          startsAt: new Date(event.slot),
        })
        .onConflictDoNothing()
      const [mineBooked] = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(and(eq(appointments.workspaceId, call.workspaceId), eq(appointments.sessionId, call.sessionId!)))
      booking = mineBooked ? 'Added to Appointments. ' : 'That time was taken by another booking, so call this person back. '
    }

    if (call.leadId) {
      await db
        .update(leads)
        .set({ lastActivity: `Test call · ${result.outcome}`, updatedAt: sql`now()` })
        .where(and(eq(leads.id, call.leadId), eq(leads.workspaceId, call.workspaceId)))
    }
    await db
      .update(calls)
      .set({ summary: booking + result.summary, outcome: result.outcome, fields: result.fields, processing: 'done' })
      .where(mine)
    return 200
  } catch (error) {
    await db.update(calls).set({ processing: 'pending' }).where(mine)
    throw error
  }
}
