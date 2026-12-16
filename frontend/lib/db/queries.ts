import 'server-only'
import { redact, redactLines } from '../redact'
import { phoneKey, suppressedNumbers } from '../suppression'
import { desc, eq } from 'drizzle-orm'
import { db, pool } from '@/lib/db'
import { clockTime } from '@/lib/hours'
import { aiCallers, calls, leads, workspaces } from '@/lib/db/schema'
import { requireWorkspace } from '@/lib/workspace'
import { activeStates } from '@/lib/call-state'
import type { CallRecord, Lead, LeadStage } from '@/lib/demo-data'

const istFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function formatIST(date: Date) {
  const parts = Object.fromEntries(istFormat.formatToParts(date).map((p) => [p.type, p.value]))
  return `${parts.day} ${parts.month}, ${parts.hour}:${parts.minute}`
}

export async function getLeads(): Promise<Lead[]> {
  const { id } = await requireWorkspace()
  const rows = await db.select().from(leads).where(eq(leads.workspaceId, id)).orderBy(desc(leads.updatedAt), desc(leads.id))
  const proven = new Set((await pool.query<{ lead_id: number }>(`select distinct lead_id from consent_records where workspace_id = $1 and status = 'granted'`, [id])).rows.map((r) => r.lead_id))
  const listed = await suppressedNumbers(pool, id)
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    source: r.source,
    stage: r.stage as LeadStage,
    owner: r.owner,
    budget: r.budget || '—',
    interest: r.interest || '—',
    consent: r.consent as Lead['consent'],
    proof: proven.has(r.id),
    suppressed: listed.has(phoneKey(r.phone)),
    lastActivity: r.lastActivity || `Added · ${formatIST(r.createdAt)}`,
  }))
}

export async function getCalls(): Promise<CallRecord[]> {
  const { id } = await requireWorkspace()
  const rows = await db.select().from(calls).where(eq(calls.workspaceId, id)).orderBy(desc(calls.startedAt), desc(calls.id))
  const names = new Map((await db.select({ id: aiCallers.id, name: aiCallers.name }).from(aiCallers).where(eq(aiCallers.workspaceId, id))).map((c) => [c.id, c.name]))
  return rows.map((r) => ({
    id: r.id,
    contact: r.contact,
    phone: r.phone,
    direction: r.direction as CallRecord['direction'],
    agent: r.agent,
    agentVersion: r.agentVersion,
    agentId: r.aiCallerId,
    agentName: names.get(r.aiCallerId ?? 0) ?? r.agent,
    qualified: r.qualified,
    handoffReason: redact(r.handoffReason ?? ''),
    language: r.language,
    durationSec: r.durationSec,
    status: r.status as CallRecord['status'],
    outcome: redact(r.outcome),
    result: r.outcomeCode,
    intent: r.intent,
    sentiment: r.sentiment,
    score: r.qualityScore,
    campaign: r.campaign,
    isTest: r.isTest,
    cost: Number(r.cost),
    startedAt: formatIST(r.startedAt),
    // Hidden again here, for words saved before the rule.
    summary: redact(r.summary),
    fields: r.fields.map((f) => ({ label: f.label, value: redact(f.value) })),
    transcript: redactLines(r.transcript),
    hasRecording: Boolean(r.sessionId) && !r.recordingDeletedAt && r.durationSec > 0,
    running: (activeStates as readonly string[]).includes(r.state ?? ''),
  }))
}

export async function getAiCallers() {
  const { id } = await requireWorkspace()
  return db.select().from(aiCallers).where(eq(aiCallers.workspaceId, id)).orderBy(desc(aiCallers.updatedAt), desc(aiCallers.id))
}

/** Whether the business has told its AI employees anything about itself. */
export async function hasBusinessInfo(workspaceId: number) {
  const [row] = await db.select({ address: workspaces.address, fees: workspaces.fees, info: workspaces.info }).from(workspaces).where(eq(workspaces.id, workspaceId))
  return Boolean(row.address || row.fees || row.info)
}

/** "9:00 AM to 9:00 PM", for the screens that say when appointments can be booked. */
export async function workingHours(workspaceId: number) {
  const [row] = await db.select({ opens: workspaces.opens, closes: workspaces.closes }).from(workspaces).where(eq(workspaces.id, workspaceId))
  return `${clockTime(row.opens)} to ${clockTime(row.closes)}`
}
