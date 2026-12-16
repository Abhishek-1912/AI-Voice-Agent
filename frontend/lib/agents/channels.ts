// Which employee serves a channel, and copying an employee to another business of the same person.
import type { Pool } from 'pg'
import { can } from '../permissions.ts'
import { createAgent, type Actor } from './lifecycle.ts'
import type { AgentConfig } from './config.ts'

type Answer = { ok: true } | { ok: false; error: string }
const forbidden: Answer = { ok: false, error: 'Only an owner or admin can do this.' }
const missing: Answer = { ok: false, error: 'AI employee not found' }

/** Which AI employee answers the browser, and which answers the business's phone number. */
export async function assignChannel(pool: Pool, actor: Actor, channel: string, agentId: number, use: boolean): Promise<Answer> {
  if (!can(actor.role, 'agents.publish')) return forbidden
  if (channel !== 'browser' && channel !== 'phone') return { ok: false, error: 'That channel is not available yet.' }
  const found = await pool.query(`select 1 from ai_callers where id = $1 and workspace_id = $2 and status <> 'archived'`, [agentId, actor.workspaceId])
  if (!found.rowCount) return missing
  if (use)
    await pool.query(
      `insert into agent_channels (workspace_id, channel, agent_id) values ($1, $2, $3)
       on conflict (workspace_id, channel) do update set agent_id = excluded.agent_id`,
      [actor.workspaceId, channel, agentId],
    )
  else await pool.query('delete from agent_channels where workspace_id = $1 and channel = $2 and agent_id = $3', [actor.workspaceId, channel, agentId])
  return { ok: true }
}

export async function channelAgent(pool: Pool, workspaceId: number, channel: 'browser' | 'phone') {
  const { rows } = await pool.query<{ agentId: number }>('select agent_id as "agentId" from agent_channels where workspace_id = $1 and channel = $2', [workspaceId, channel])
  return rows[0]?.agentId
}

/** A draft in the other business with the same settings. Knowledge and the person to email stay behind. */
export async function copyAgent(pool: Pool, from: Actor, to: Actor, id: number): Promise<Answer> {
  if (!can(from.role, 'callers.edit') || !can(to.role, 'callers.edit')) return forbidden
  const {
    rows: [found],
  } = await pool.query<{ draft: AgentConfig }>('select draft from ai_callers where id = $1 and workspace_id = $2', [id, from.workspaceId])
  if (!found) return missing
  const created = await createAgent(pool, to, {
    ...found.draft,
    knowledge: [],
    knowledgeIds: [],
    handoff: { ...found.draft.handoff, notifyUserId: null },
  })
  return created.ok ? { ok: true } : { ok: false, error: created.error }
}
