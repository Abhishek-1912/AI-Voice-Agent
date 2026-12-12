import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { aiCallers, calls, leads, type TranscriptLine } from '@/lib/db/schema'
import { requireWorkspace } from '@/lib/workspace'

const languageCodes: Record<string, string> = { Telugu: 'te-IN', Hindi: 'hi-IN', English: 'en-IN' }
const VOICE_URL = process.env.VOICE_SERVICE_URL ?? 'http://127.0.0.1:8765'

const fail = (error: string, status: number) => Response.json({ error }, { status })

function voice(path: string, body: unknown) {
  return fetch(`${VOICE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Voice-Secret': process.env.VOICE_SERVICE_SECRET ?? '' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  })
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export async function POST(request: Request) {
  const workspace = await requireWorkspace()
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('Not allowed', 415)

  const raw = await request.text()
  if (raw.length > 4_000_000) return fail('Recording is too long', 413)
  let body: { callerId?: unknown; leadId?: unknown; sessionId?: unknown; end?: unknown; history?: unknown; audio?: unknown; mime?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return fail('Bad request', 400)
  }

  const id = Number(body?.callerId)
  if (!Number.isInteger(id) || id <= 0) return fail('AI caller not found', 404)
  const [caller] = await db
    .select()
    .from(aiCallers)
    .where(and(eq(aiCallers.id, id), eq(aiCallers.workspaceId, workspace.id)))
  if (!caller) return fail('AI caller not found', 404)

  let lead: typeof leads.$inferSelect | undefined
  if (body.leadId !== undefined) {
    const leadId = Number(body.leadId)
    if (!Number.isInteger(leadId) || leadId <= 0) return fail('Lead not found', 404)
    ;[lead] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspace.id)))
    if (!lead) return fail('Lead not found', 404)
    if (lead.consent !== 'Verified' || lead.stage === 'Do Not Contact') return fail('This lead cannot be called', 403)
  }

  const sessionId = String(body.sessionId ?? '')
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) return fail('Bad request', 400)
  const thisCall = and(eq(calls.workspaceId, workspace.id), eq(calls.sessionId, sessionId))
  const [saved] = await db.select().from(calls).where(thisCall)

  try {
    if (body.end) {
      if (!saved) return fail('Call not found', 404)
      const response = await voice('/service-summary', { transcript: saved.transcript, collect: caller.collect })
      const data = await response.json()
      if (!response.ok) return Response.json(data, { status: response.status })
      await db.update(calls).set({ summary: data.summary, outcome: data.outcome, fields: data.fields }).where(thisCall)
      if (saved.leadId) {
        await db
          .update(leads)
          .set({ lastActivity: `Test call · ${data.outcome}`, updatedAt: sql`now()` })
          .where(and(eq(leads.id, saved.leadId), eq(leads.workspaceId, workspace.id)))
      }
      return Response.json({ summary: data.summary })
    }

    const collect = caller.collect ? `\nDetails to collect: ${caller.collect}` : ''
    const response = await voice('/service-turn', {
      language: languageCodes[caller.language],
      greeting: caller.greeting,
      instructions: lead
        ? `${caller.instructions}${collect}\nYou are calling ${lead.name} back about their enquiry${lead.interest ? ` on: ${lead.interest}` : ''}.`
        : `${caller.instructions}${collect}`,
      history: Array.isArray(body.history) ? body.history.slice(-12) : [],
      audio: body.audio,
      mime: body.mime,
    })
    const data = await response.json()
    if (!response.ok) return Response.json(data, { status: response.status })

    const elapsed = saved ? Math.min(Math.round((Date.now() - saved.startedAt.getTime()) / 1000), 3600) : 0
    const lines: TranscriptLine[] = [
      ...(data.heard ? [{ speaker: 'Caller' as const, text: String(data.heard), t: clock(elapsed) }] : []),
      { speaker: 'AI' as const, text: String(data.reply), t: clock(elapsed) },
    ]
    if (saved) {
      await db.update(calls).set({ transcript: [...saved.transcript, ...lines], durationSec: elapsed }).where(thisCall)
    } else {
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
        transcript: lines,
      })
    }
    return Response.json(data)
  } catch (error) {
    console.error('test call failed', error)
    return fail('The test call failed. Check that the voice service is running (start.sh).', 503)
  }
}
