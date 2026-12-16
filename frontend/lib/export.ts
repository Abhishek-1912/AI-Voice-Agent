// CSV downloads of a business's calls and leads. Never the words of a call.
import 'server-only'
import { redact } from '@/lib/redact'
import { desc, eq } from 'drizzle-orm'
import { record } from '@/lib/activity'
import { toCsv } from '@/lib/csv'
import { db } from '@/lib/db'
import { aiCallers, calls, leads } from '@/lib/db/schema'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

const MAX_ROWS = 50_000
const india = (date: Date) => date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

async function leadRows(workspaceId: number) {
  const rows = await db.select().from(leads).where(eq(leads.workspaceId, workspaceId)).orderBy(desc(leads.createdAt), desc(leads.id)).limit(MAX_ROWS)
  return {
    headers: ['Name', 'Phone', 'Source', 'Stage', 'Owner', 'Budget', 'Interest', 'Consent', 'Last activity', 'Added'],
    rows: rows.map((r) => [r.name, r.phone, r.source, r.stage, r.owner, r.budget, r.interest, r.consent, r.lastActivity, india(r.createdAt)]),
  }
}

async function callRows(workspaceId: number) {
  const rows = await db.select().from(calls).where(eq(calls.workspaceId, workspaceId)).orderBy(desc(calls.startedAt), desc(calls.id)).limit(MAX_ROWS)
  const names = new Map((await db.select({ id: aiCallers.id, name: aiCallers.name }).from(aiCallers).where(eq(aiCallers.workspaceId, workspaceId))).map((c) => [c.id, c.name]))
  return {
    headers: ['Date', 'Contact', 'Phone', 'Direction', 'AI employee', 'Language', 'Seconds', 'Status', 'Outcome', 'Result', 'Intent', 'Sentiment', 'AI score', 'Campaign', 'Test call', 'Summary'],
    rows: rows.map((r) => [
      india(r.startedAt),
      r.contact,
      r.phone,
      r.direction,
      names.get(r.aiCallerId ?? 0) ?? r.agent,
      r.language,
      r.durationSec,
      r.status,
      redact(r.outcome),
      r.outcomeCode,
      r.intent,
      r.sentiment,
      r.qualityScore,
      r.campaign,
      r.isTest ? 'Yes' : 'No',
      redact(r.summary),
    ]),
  }
}

const files = { leads: leadRows, calls: callRows }

/** A GET endpoint that sends one of the signed-in business's tables as a file. */
export function exportRoute(kind: keyof typeof files) {
  return async function GET() {
    const workspace = await requireWorkspace()
    if (!can(workspace.role, 'data.export')) return Response.json({ error: 'Only an owner or admin can download this.' }, { status: 403 })
    const { headers, rows } = await files[kind](workspace.id)
    await record(workspace.id, workspace.userId, `Downloaded ${kind} as a CSV file`, rows.length === 1 ? '1 row' : `${rows.length} rows`)
    return new Response(toCsv(headers, rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${kind}-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      },
    })
  }
}
