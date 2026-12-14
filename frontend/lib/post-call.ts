// What is made from a finished call: the booking, the summary and the lead's note. Safe to run again.
import { and, eq, ne, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { agentVersions, aiCallers, appointments, calls, leads, workspaces } from '@/lib/db/schema'
import { JobError, type Job } from '@/lib/jobs'
import { voice } from '@/lib/voice'

type Call = typeof calls.$inferSelect
type Summary = { outcome: string; summary: string; fields: { label: string; value: string }[] }

const mine = (job: Job) => and(eq(calls.id, job.callId), eq(calls.workspaceId, job.workspaceId))
const slotOf = (job: Job) => (typeof job.payload.slot === 'string' ? new Date(job.payload.slot) : null)

/** Books the time the caller agreed, once. Returns the words that go in front of the summary. */
async function book(call: Call, slot: Date | null) {
  // An earlier report of this call, a guess made while its service was silent, may have booked another time.
  const ofThisCall = and(eq(appointments.workspaceId, call.workspaceId), eq(appointments.sessionId, call.sessionId!), eq(appointments.status, 'Requested'))
  await db.delete(appointments).where(slot ? and(ofThisCall, ne(appointments.startsAt, slot)) : ofThisCall)
  if (!slot) return ''
  await db
    .insert(appointments)
    .values({
      workspaceId: call.workspaceId,
      sessionId: call.sessionId,
      name: call.leadId ? call.contact : 'Name not given',
      phone: call.phone,
      startsAt: slot,
    })
    .onConflictDoNothing()
  const [booked] = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.workspaceId, call.workspaceId), eq(appointments.sessionId, call.sessionId!)))
  return booked ? 'Added to Appointments. ' : 'That time was taken by another booking, so call this person back. '
}

/** The details to pick out of this call: those of the version it ran with, else the caller's current ones. */
async function detailsOf(call: Call) {
  if (call.agentVersionId) {
    const [version] = await db.select({ config: agentVersions.config }).from(agentVersions).where(eq(agentVersions.id, call.agentVersionId))
    if (version) return version.config.fields.map((f) => f.label).join(', ')
  }
  const [caller] = call.aiCallerId ? await db.select({ collect: aiCallers.collect }).from(aiCallers).where(eq(aiCallers.id, call.aiCallerId)) : []
  return caller?.collect ?? ''
}

async function summarise(call: Call): Promise<Summary> {
  if (!call.transcript.some((line) => line.speaker === 'Caller'))
    return { outcome: 'No conversation', summary: 'Nothing was said on this call.', fields: [] }
  const response = await voice('/live/summary', { method: 'POST', body: { transcript: call.transcript, collect: await detailsOf(call) } }).catch(
    () => null,
  )
  if (!response?.ok) throw new JobError(`summary service ${response ? `answered ${response.status}` : 'could not be reached'}`)
  return response.json()
}

async function save(job: Job, result: Summary, booking: string) {
  await db
    .update(calls)
    .set({ summary: booking + result.summary, outcome: result.outcome, fields: result.fields, processing: 'done' })
    .where(mine(job))
}

export async function postCall(job: Job) {
  const [call] = await db.select().from(calls).where(mine(job))
  if (!call || call.processing === 'done') return
  const [business] = await db.select({ deleting: workspaces.deletionRequestedAt }).from(workspaces).where(eq(workspaces.id, call.workspaceId))
  if (business?.deleting) return save(job, { outcome: 'No summary', summary: 'Not made: the business is being deleted.', fields: [] }, '')

  await db
    .update(calls)
    .set({ processing: 'running', processingAttempts: job.attempts, processingAt: sql`now()` })
    .where(mine(job))
  const booking = await book(call, slotOf(job))
  const result = await summarise(call)

  const said = result.fields.find((f) => /name/i.test(f.label))?.value
  if (said && !call.leadId)
    await db
      .update(appointments)
      .set({ name: said })
      .where(
        and(eq(appointments.workspaceId, call.workspaceId), eq(appointments.sessionId, call.sessionId!), eq(appointments.name, 'Name not given')),
      )
  if (call.leadId)
    await db
      .update(leads)
      .set({ lastActivity: `Test call · ${result.outcome}`, updatedAt: sql`now()` })
      .where(and(eq(leads.id, call.leadId), eq(leads.workspaceId, call.workspaceId)))
  await save(job, result, booking)
}

/** After the last try: the call is shown without a summary. `jobs:retry` tries again. */
export async function giveUpPostCall(job: Job) {
  const [call] = await db.select().from(calls).where(mine(job))
  if (!call || call.processing === 'done') return
  // A booking that cannot be made must not leave the call looking unfinished.
  const booking = await book(call, slotOf(job)).catch(() => 'The agreed time could not be booked, so call this person back. ')
  await save(job, { outcome: 'No summary', summary: 'A summary could not be made for this call.', fields: [] }, booking)
}
