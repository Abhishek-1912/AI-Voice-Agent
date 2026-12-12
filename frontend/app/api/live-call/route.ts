import { and, eq, gte, ne, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { aiCallers, appointments, calls, leads, workspaces, type TranscriptLine } from '@/lib/db/schema'
import { clockTime, closedDayNames } from '@/lib/hours'
import { requireWorkspace } from '@/lib/workspace'

const languageCodes: Record<string, string> = { Telugu: 'te-IN', Hindi: 'hi-IN', English: 'en-IN' }
const VOICE_URL = process.env.VOICE_SERVICE_URL ?? 'http://127.0.0.1:8766'

const fail = (error: string, status: number) => Response.json({ error }, { status })
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

function voice(path: string, body?: unknown) {
  return fetch(`${VOICE_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Voice-Secret': process.env.VOICE_SERVICE_SECRET ?? '' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  })
}

type Saved = typeof calls.$inferSelect

/** Copies new lines from the voice service into the saved call. */
async function sync(saved: Saved, path: string, method: 'GET' | 'POST') {
  const response = await voice(`${path}/${saved.sessionId}`, method === 'POST' ? {} : undefined)
  if (!response.ok) return { transcript: saved.transcript, done: true, slot: null }
  const data: { lines: { speaker: 'AI' | 'Caller'; text: string }[]; done: boolean; slot: string | null; seconds: number } =
    await response.json()

  const durationSec = data.seconds
  const newLines = data.lines.slice(saved.transcript.length)
  const transcript: TranscriptLine[] = [
    ...saved.transcript,
    ...newLines.map((line) => ({ ...line, t: clock(durationSec) })),
  ]
  // Saved on every check, so the minutes are right even if the page is closed mid-call.
  if (newLines.length || durationSec !== saved.durationSec) {
    await db.update(calls).set({ transcript, durationSec }).where(eq(calls.id, saved.id))
  }
  return { transcript, done: data.done, slot: data.slot }
}

export async function POST(request: Request) {
  const workspace = await requireWorkspace()
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('Not allowed', 415)
  const raw = await request.text()
  if (raw.length > 120_000) return fail('Too large', 413)
  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw)
  } catch {
    return fail('Bad request', 400)
  }

  const sessionId = String(body.sessionId ?? '')
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) return fail('Bad request', 400)
  const thisCall = and(eq(calls.workspaceId, workspace.id), eq(calls.sessionId, sessionId))
  const [saved] = await db.select().from(calls).where(thisCall)

  const callerId = Number(body.callerId)
  const [caller] = Number.isInteger(callerId)
    ? await db.select().from(aiCallers).where(and(eq(aiCallers.id, callerId), eq(aiCallers.workspaceId, workspace.id)))
    : []
  if (!caller) return fail('AI caller not found', 404)

  try {
    if (body.action === 'sync') {
      if (!saved) return fail('Call not found', 404)
      return Response.json(await sync(saved, '/live/transcript', 'GET'))
    }

    if (body.action === 'end') {
      if (!saved) return fail('Call not found', 404)
      const { transcript, slot } = await sync(saved, '/live/stop', 'POST')
      const response = await voice('/live/summary', { transcript, collect: caller.collect })
      if (!response.ok) return fail('Could not make a summary', 502)
      const data = await response.json()
      await db.update(calls).set({ summary: data.summary, outcome: data.outcome, fields: data.fields }).where(thisCall)
      if (saved.leadId) {
        await db
          .update(leads)
          .set({ lastActivity: `Test call · ${data.outcome}`, updatedAt: sql`now()` })
          .where(and(eq(leads.id, saved.leadId), eq(leads.workspaceId, workspace.id)))
      }
      let booking = ''
      if (slot) {
        const said = (data.fields as { label: string; value: string }[]).find((f) => /name/i.test(f.label))?.value
        const added = await db
          .insert(appointments)
          .values({
            workspaceId: workspace.id,
            sessionId,
            name: saved.leadId ? saved.contact : said || 'Name not given',
            phone: saved.phone,
            startsAt: new Date(slot),
          })
          .onConflictDoNothing()
          .returning({ id: appointments.id })
        booking = added.length
          ? 'Added to Appointments. '
          : 'That time was taken by another booking, so call this person back. '
      }
      return Response.json({ summary: booking + data.summary })
    }

    if (body.action !== 'offer' || saved) return fail('Bad request', 400)

    let lead: typeof leads.$inferSelect | undefined
    if (body.leadId !== undefined) {
      const leadId = Number(body.leadId)
      if (!Number.isInteger(leadId) || leadId <= 0) return fail('Lead not found', 404)
      ;[lead] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspace.id)))
      if (!lead) return fail('Lead not found', 404)
      if (lead.consent !== 'Verified' || lead.stage === 'Do Not Contact') return fail('This lead cannot be called', 403)
    }

    const booked = await db
      .select({ startsAt: appointments.startsAt })
      .from(appointments)
      .where(
        and(
          eq(appointments.workspaceId, workspace.id),
          ne(appointments.status, 'Cancelled'),
          gte(appointments.startsAt, new Date(Date.now() - 3_600_000)),
        ),
      )
      .orderBy(appointments.startsAt)
      .limit(500)
    const [business] = await db.select().from(workspaces).where(eq(workspaces.id, workspace.id))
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
    const about = lead
      ? `\nYou are calling ${lead.name} back about their enquiry${lead.interest ? ` on: ${lead.interest}` : ''}.`
      : ''
    const response = await voice('/live/offer', {
      sdp: body.sdp,
      type: 'offer',
      sessionId,
      language: languageCodes[caller.language],
      greeting: caller.greeting,
      instructions: `${caller.instructions}${collect}${about}\n\nBusiness information. Answer the caller's questions from this and never guess beyond it:\n${facts}`,
      opens: business.opens,
      closes: business.closes,
      closedDays: business.closedDays,
      booked: booked.map((a) => a.startsAt.toISOString()),
    })
    if (!response.ok) return fail('Could not start the call', response.status === 429 ? 429 : 502)
    const answer = await response.json()
    await db.insert(calls).values({
      workspaceId: workspace.id,
      sessionId,
      leadId: lead?.id,
      contact: lead?.name ?? 'Browser test',
      phone: lead?.phone ?? '—',
      direction: lead ? 'Outbound' : 'Inbound',
      agent: caller.name,
      language: caller.language,
      status: 'Completed',
      outcome: 'Test call',
      campaign: 'Browser test',
      summary: 'No summary yet. Click End call to make one.',
    })
    return Response.json({ sdp: answer.sdp, type: answer.type })
  } catch (error) {
    console.error('live call failed', error)
    return fail('The call failed. Check that the voice service is running (start.sh).', 503)
  }
}
