import 'server-only'
import { and, desc, eq, gte, ne, sql } from 'drizzle-orm'
import { db, pool } from '@/lib/db'
import { aiCallers, calls } from '@/lib/db/schema'
import { voice } from '@/lib/voice'
import { changedSections, type AgentConfig } from './config'
import { fill, listItems, withKnowledge } from './knowledge'

export type Agent = typeof aiCallers.$inferSelect
export type Version = { id: number; number: number; note: string; config: AgentConfig; createdAt: Date; by: string }
export type Voice = { id: string; name: string }

/** The business's AI employees, with what each did in the last seven days. */
export async function listAgents(workspaceId: number, archived: boolean) {
  const agents = await db
    .select()
    .from(aiCallers)
    .where(and(eq(aiCallers.workspaceId, workspaceId), archived ? undefined : ne(aiCallers.status, 'archived')))
    .orderBy(desc(aiCallers.updatedAt), desc(aiCallers.id))
  const recent = await db
    .select({ id: calls.aiCallerId, calls: sql<number>`count(*)::int`, seconds: sql<number>`coalesce(sum(${calls.durationSec}), 0)::int` })
    .from(calls)
    .where(and(eq(calls.workspaceId, workspaceId), eq(calls.isTest, false), gte(calls.startedAt, new Date(Date.now() - 7 * 86_400_000))))
    .groupBy(calls.aiCallerId)
  const { rows: live } = await pool.query<{ id: number; config: AgentConfig; draft: AgentConfig }>(
    `select a.id, v.config, a.draft from ai_callers a join agent_versions v on v.id = a.published_version_id where a.workspace_id = $1`,
    [workspaceId],
  )
  const library = await listItems(pool, workspaceId)
  const changed = new Set(live.filter((r) => changedSections(r.config, fill(r.draft, library)).length).map((r) => r.id))
  return agents.map((agent) => {
    const week = recent.find((r) => r.id === agent.id)
    return { ...agent, unpublished: changed.has(agent.id), calls: week?.calls ?? 0, minutes: Math.ceil((week?.seconds ?? 0) / 60) }
  })
}

/** One AI employee of this business with its versions, newest first. */
export async function getAgent(workspaceId: number, id: number) {
  if (!Number.isInteger(id) || id <= 0) return null
  const [agent] = await db.select().from(aiCallers).where(and(eq(aiCallers.id, id), eq(aiCallers.workspaceId, workspaceId)))
  if (!agent) return null
  const { rows: versions } = await pool.query<Version>(
    `select v.id, v.number, v.note, v.config, v.created_at as "createdAt", coalesce(u.name, '') as by
     from agent_versions v left join "user" u on u.id = v.created_by where v.agent_id = $1 order by v.number desc`,
    [agent.id],
  )
  const live = versions.find((v) => v.id === agent.publishedVersionId)
  // The screens compare and show the draft with today's text of the items it uses.
  return { agent: { ...agent, draft: await withKnowledge(pool, workspaceId, agent.draft) }, versions, live }
}

/** The voices the speech provider offers, or null when the voice service cannot be asked. */
export async function listVoices() {
  const response = await voice('/live/voices', { timeout: 3000 }).catch(() => null)
  if (!response?.ok) return null
  return (await response.json()) as { provider: string; voices: Voice[] }
}
