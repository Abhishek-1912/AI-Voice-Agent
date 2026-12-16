import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import { activeStates, statusFor } from '@/lib/call-state'
import { db } from '@/lib/db'
import { businessDeletions, calls, invitations, memberships, workspaces } from '@/lib/db/schema'
import { removeQueuedRecordings } from '@/lib/deletion'
import { log } from '@/lib/log'
import { sendMail } from '@/lib/mailer'
import { voice } from '@/lib/voice'

/** The privacy notice promises this number. Change both together. */
export const RECOVERY_DAYS = 30

export type Outcome = { ok: true } | { ok: false; error: string }
const day = (date: Date) => date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
const open = and(isNull(businessDeletions.cancelledAt), isNull(businessDeletions.completedAt))

/** The owner asks. Everything stops at once; nothing is removed for RECOVERY_DAYS. */
export async function requestDeletion(actor: { id: number; userId: string }, typedName: string): Promise<Outcome> {
  const done = await db.transaction(async (tx) => {
    // The lock createCall takes, so no new call can start while this one decides.
    await tx.execute(sql`select pg_advisory_xact_lock(7301)`)
    const [business] = await tx.select().from(workspaces).where(eq(workspaces.id, actor.id)).for('update')
    const [me] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.workspaceId, actor.id), eq(memberships.userId, actor.userId)))
      .for('update')
    if (!business || business.deletionRequestedAt || me?.role !== 'owner') return { error: 'Only an owner can delete this business.' }
    if (typedName.trim() !== business.name) return { error: 'Type the business name exactly as shown.' }

    const purgeAfter = new Date(Date.now() + RECOVERY_DAYS * 86_400_000)
    // A new webhook key: the old link stays dead even if the business is kept.
    await tx
      .update(workspaces)
      .set({ deletionRequestedAt: new Date(), webhookKey: randomUUID().replaceAll('-', ''), webhookKeyPrevious: null, webhookPreviousExpiresAt: null, calendarKey: null })
      .where(eq(workspaces.id, actor.id))
    await tx.insert(businessDeletions).values({ workspaceId: actor.id, requestedBy: actor.userId, requestedAt: new Date(), purgeAfter })
    await tx.delete(invitations).where(eq(invitations.workspaceId, actor.id))
    // Sign out people who have no other business. Others are shut out of this one by every request.
    await tx.execute(sql`
      delete from "session" where "userId" in (
        select m.user_id from memberships m where m.workspace_id = ${actor.id} and m.user_id <> ${actor.userId}
          and not exists (
            select 1 from memberships o join workspaces w on w.id = o.workspace_id
            where o.user_id = m.user_id and w.deletion_requested_at is null))`)
    const running = await tx
      .select({ id: calls.id, sessionId: calls.sessionId })
      .from(calls)
      .where(and(eq(calls.workspaceId, actor.id), inArray(calls.state, [...activeStates]), isNotNull(calls.sessionId)))
    const owners = await tx.execute<{ email: string }>(sql`
      select u.email from memberships m join "user" u on u.id = m.user_id where m.workspace_id = ${actor.id} and m.role = 'owner'`)
    return { purgeAfter, running, name: business.name, owners: owners.rows }
  })
  if ('error' in done) return { ok: false, error: done.error! }

  log('info', 'deletion.requested', { workspaceId: actor.id })
  for (const call of done.running) await stopCall(call)
  for (const { email } of done.owners) {
    await sendMail({
      to: email,
      subject: `${done.name} will be deleted on ${day(done.purgeAfter)}`,
      text: `Deletion of "${done.name}" was requested. Calls and integrations are stopped now. Its data is removed for good on ${day(done.purgeAfter)}.\n\nAn owner can stop this before then:\n${process.env.BETTER_AUTH_URL}/account`,
    }).catch(() => false)
  }
  return { ok: true }
}

async function stopCall(call: { id: number; sessionId: string | null }) {
  try {
    const response = await voice(`/live/stop/${call.sessionId}`, { method: 'POST', body: {}, timeout: 15_000 })
    // The voice service does not know the call, so nothing will report it.
    if (response.status === 404)
      await db
        .update(calls)
        .set({ state: 'CANCELLED', status: statusFor('CANCELLED'), processing: 'done', summary: 'The call did not connect.' })
        .where(and(eq(calls.id, call.id), inArray(calls.state, ['CREATED', 'QUEUED', 'RINGING'])))
  } catch (error) {
    log('warn', 'deletion.call_not_stopped', { callId: call.id, error })
  }
}

/** Businesses this person belongs to that are waiting to be deleted. */
export async function waitingForDeletion(userId: string) {
  return db
    .select({ id: workspaces.id, name: workspaces.name, role: memberships.role, purgeAfter: businessDeletions.purgeAfter })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .innerJoin(businessDeletions, and(eq(businessDeletions.workspaceId, workspaces.id), open))
    .where(eq(memberships.userId, userId))
}

/** Possible only for an owner, within the 30 days, and before removal has started. */
export async function cancelDeletion(userId: string, workspaceId: number): Promise<Outcome> {
  const refused = { ok: false as const, error: 'This deletion can no longer be cancelled.' }
  if (!Number.isInteger(workspaceId)) return refused
  return db.transaction(async (tx): Promise<Outcome> => {
    const [record] = await tx.select().from(businessDeletions).where(and(eq(businessDeletions.workspaceId, workspaceId), open)).for('update')
    const [me] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    if (!record || record.startedAt || record.purgeAfter <= new Date() || me?.role !== 'owner') return refused
    await tx.update(businessDeletions).set({ cancelledAt: new Date(), cancelledBy: userId }).where(eq(businessDeletions.id, record.id))
    await tx.update(workspaces).set({ deletionRequestedAt: null }).where(eq(workspaces.id, workspaceId))
    log('info', 'deletion.cancelled', { workspaceId })
    return { ok: true }
  })
}

/**
 * Removes the database rows of one business, keeping minute records and a queue of its recordings.
 * Runs once: a second attempt sees started_at and does nothing.
 */
async function removeRows(deletionId: number) {
  await db.transaction(async (tx) => {
    const [record] = await tx.select().from(businessDeletions).where(and(eq(businessDeletions.id, deletionId), open)).for('update')
    if (!record || record.startedAt || record.purgeAfter > new Date()) return
    const id = record.workspaceId
    await tx.execute(sql`
      insert into pending_deletions (session_id, deletion_id)
      select session_id, ${deletionId}::int from (
        select session_id from calls where workspace_id = ${id}
        union select session_id from usage_events where workspace_id = ${id}
        union select session_id from appointments where workspace_id = ${id}) s
      where session_id is not null
      on conflict (session_id) do update set deletion_id = excluded.deletion_id`)
    await tx.execute(sql`
      insert into billing_records (deletion_id, workspace_id, started_at, seconds)
      select ${deletionId}::int, workspace_id, started_at, seconds from usage_events where workspace_id = ${id}`)
    const {
      rows: [removed],
    } = await tx.execute(sql`
      select
        (select count(*) from leads where workspace_id = ${id})::int as leads,
        (select count(*) from calls where workspace_id = ${id})::int as calls,
        (select count(*) from appointments where workspace_id = ${id})::int as appointments,
        (select count(*) from ai_callers where workspace_id = ${id})::int as "aiCallers",
        (select count(*) from knowledge_items where workspace_id = ${id})::int as "knowledgeItems",
        (select count(*) from memberships where workspace_id = ${id})::int as members`)
    // The business name typed at sign-up sits on the owner's account too.
    await tx.execute(sql`
      update "user" set "businessName" = '' where id in (
        select user_id from memberships where workspace_id = ${id} and role = 'owner'
        union select owner_id from workspaces where id = ${id} and owner_id is not null)`)
    // Everything else of the business goes with its row.
    await tx.delete(workspaces).where(eq(workspaces.id, id))
    await tx.update(businessDeletions).set({ startedAt: new Date(), removed }).where(eq(businessDeletions.id, deletionId))
  })
}

async function finish(deletionId: number) {
  await removeQueuedRecordings()
  const {
    rows: [{ left }],
  } = await db.execute<{ left: number }>(sql`select count(*)::int as left from pending_deletions where deletion_id = ${deletionId}`)
  await db
    .update(businessDeletions)
    .set(
      left
        ? { attempts: sql`${businessDeletions.attempts} + 1`, lastError: `${left} recording(s) not removed yet` }
        : { attempts: sql`${businessDeletions.attempts} + 1`, lastError: '', completedAt: new Date() },
    )
    .where(and(eq(businessDeletions.id, deletionId), open))
  log(left ? 'warn' : 'info', left ? 'deletion.incomplete' : 'deletion.completed', { deletionId, recordingsLeft: left })
}

/**
 * The background job. The voice service asks for maintenance every hour (and every minute while that
 * fails), so no browser is involved. Safe to run any number of times; what fails is tried again.
 */
export async function purgeDueBusinesses() {
  const due = await db
    .select({ id: businessDeletions.id })
    .from(businessDeletions)
    .where(and(open, lte(businessDeletions.purgeAfter, new Date())))
    .limit(20)
  for (const { id } of due) {
    try {
      await removeRows(id)
      await finish(id)
    } catch (error) {
      log('error', 'deletion.failed', { deletionId: id, error })
      await db
        .update(businessDeletions)
        .set({ attempts: sql`${businessDeletions.attempts} + 1`, lastError: (error as Error).name })
        .where(eq(businessDeletions.id, id))
    }
  }
}
