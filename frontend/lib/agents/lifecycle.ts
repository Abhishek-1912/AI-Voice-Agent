// What can be done to an AI employee: edit its draft, publish it, pause, archive and restore it.
// Every step is checked against the person's role and business. It takes the database as an argument, so it can
// also be used and tested outside the website.
import type { Pool, PoolClient } from 'pg'
import { can, type Permission } from '../permissions.ts'
import { parseConfig, type AgentConfig } from './config.ts'
import { withKnowledge } from './knowledge.ts'

export type Actor = { workspaceId: number; userId: string; role: string }
export type Refusal = {
  ok: false
  status: 'forbidden' | 'missing' | 'stale' | 'invalid' | 'busy' | 'state'
  error: string
  errors?: Record<string, string>
}
type Done<T = object> = ({ ok: true } & T) | Refusal

type Row = {
  id: number
  status: 'draft' | 'published' | 'paused' | 'archived'
  draft: AgentConfig
  draftRevision: number
  publishedVersionId: number | null
}

const refused = (status: Refusal['status'], error: string, errors?: Record<string, string>): Refusal => ({ ok: false, status, error, errors })
const forbidden = refused('forbidden', 'Only an owner or admin can do this.')
const missing = refused('missing', 'AI employee not found')
const archived = refused('state', 'Restore this AI employee first.')
const stale = refused('stale', 'Someone else changed this employee. Reload to see their changes.')

async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const result = await work(client)
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

/** Runs one step on one caller of the actor's business, locked so that two steps cannot mix. */
function onAgent<T extends object>(pool: Pool, actor: Actor, id: number, needs: Permission, step: (client: PoolClient, row: Row) => Promise<Done<T>>) {
  if (!can(actor.role, needs)) return Promise.resolve<Done<T>>(forbidden)
  return transaction(pool, async (client): Promise<Done<T>> => {
    const {
      rows: [row],
    } = await client.query<Row>(
      `select id, status, draft, draft_revision as "draftRevision", published_version_id as "publishedVersionId"
       from ai_callers where id = $1 and workspace_id = $2 for update`,
      [id, actor.workspaceId],
    )
    return row ? step(client, row) : missing
  })
}

// The columns that existed before drafts. They hold what is live, which the list and a rollback read.
const columns = (config: AgentConfig) => {
  const labels = config.fields.map((f) => f.label)
  // The old form takes at most 500 characters here, so the spaces go when they would not fit.
  const collect = labels.join(', ').length > 500 ? labels.join(',') : labels.join(', ')
  return [config.name, config.language, config.greeting, config.instructions, collect]
}

export async function createAgent(pool: Pool, actor: Actor, config: AgentConfig): Promise<Done<{ id: number }>> {
  if (!can(actor.role, 'callers.edit')) return forbidden
  const parsed = parseConfig(config)
  if (!parsed.ok) return refused('invalid', 'Check the settings.', parsed.errors)
  const {
    rows: [row],
  } = await pool.query<{ id: number }>(
    `insert into ai_callers (workspace_id, name, language, greeting, instructions, collect, role, draft, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [actor.workspaceId, ...columns(parsed.config), parsed.config.role, parsed.config, actor.userId],
  )
  return { ok: true, id: row.id }
}

// A draft keeps only which knowledge items it uses. Their text is filled in, checked and frozen at publish.
const checked = async (client: PoolClient, actor: Actor, settings: AgentConfig) =>
  parseConfig(await withKnowledge(client, actor.workspaceId, settings))

async function writeDraft(client: PoolClient, actor: Actor, row: Row, patch: Partial<AgentConfig>): Promise<Done<{ config: AgentConfig; revision: number }>> {
  // Which items exist is settled here; their size is not, or an item that grew would block every other change.
  const { knowledgeIds } = await withKnowledge(client, actor.workspaceId, { ...row.draft, ...patch })
  const parsed = parseConfig({ ...row.draft, ...patch, knowledgeIds, knowledge: [], schema: 1 })
  if (!parsed.ok) return refused('invalid', Object.values(parsed.errors).join('. '), parsed.errors)
  const config = parsed.config
  const revision = row.draftRevision + 1
  await client.query('update ai_callers set draft = $2, draft_revision = $3, updated_at = now() where id = $1', [row.id, config, revision])
  return { ok: true, config, revision }
}

/** Changes parts of the draft. Nothing that answers calls changes. The description is a note for the team. */
export function saveDraft(pool: Pool, actor: Actor, id: number, revision: number, patch: Partial<AgentConfig>, description?: string) {
  return onAgent<{ revision: number }>(pool, actor, id, 'callers.edit', async (client, row) => {
    if (row.status === 'archived') return archived
    if (row.draftRevision !== revision) return stale
    if (patch.knowledgeIds) {
      // Ticking something that is not in this business's library is a mistake to report, not to hide.
      const ticked = await withKnowledge(client, actor.workspaceId, { ...row.draft, knowledgeIds: patch.knowledgeIds })
      if (ticked.knowledgeIds.length !== patch.knowledgeIds.length) return refused('invalid', 'That knowledge item was not found. Reload the page.')
      const sized = parseConfig(ticked)
      if (!sized.ok && sized.errors.knowledge) return refused('invalid', sized.errors.knowledge, sized.errors)
    }
    const notify = patch.handoff?.notifyUserId
    if (notify) {
      const { rowCount } = await client.query('select 1 from memberships where workspace_id = $1 and user_id = $2', [actor.workspaceId, notify])
      if (!rowCount) return refused('invalid', 'That person is not in your team.')
    }
    const saved = await writeDraft(client, actor, row, patch)
    if (saved.ok && description !== undefined) await client.query('update ai_callers set description = $2 where id = $1', [row.id, description.trim().slice(0, 500)])
    return saved.ok ? { ok: true, revision: saved.revision } : saved
  })
}

/** Copies an earlier version into the draft. Nothing that answers calls changes until it is published. */
export function restoreVersion(pool: Pool, actor: Actor, id: number, versionId: number, revision: number) {
  return onAgent<{ revision: number }>(pool, actor, id, 'callers.edit', async (client, row) => {
    if (row.status === 'archived') return archived
    if (row.draftRevision !== revision) return stale
    const {
      rows: [version],
    } = await client.query<{ config: AgentConfig }>('select config from agent_versions where id = $1 and agent_id = $2', [versionId, row.id])
    if (!version) return refused('missing', 'Version not found')
    const saved = await writeDraft(client, actor, row, version.config)
    return saved.ok ? { ok: true, revision: saved.revision } : saved
  })
}

async function freeze(client: PoolClient, actor: Actor, row: Row, config: AgentConfig, revision: number, note: string) {
  const {
    rows: [version],
  } = await client.query<{ id: number; number: number }>(
    `insert into agent_versions (workspace_id, agent_id, number, config, draft_revision, note, created_by)
     select $1, $2, coalesce(max(number), 0) + 1, $3, $4, $5, $6 from agent_versions where agent_id = $2
     returning id, number`,
    [actor.workspaceId, row.id, config, revision, note.slice(0, 200), actor.userId],
  )
  // Publishing a paused caller does not switch it back on.
  await client.query(
    `update ai_callers set published_version_id = $2, status = case when status = 'paused' then 'paused' else 'published' end,
       name = $3, language = $4, greeting = $5, instructions = $6, collect = $7, role = $8, updated_at = now()
     where id = $1`,
    [row.id, version.id, ...columns(config), config.role],
  )
  return version.number
}

/** Makes the draft the version that answers calls. Calls already running keep theirs. */
export function publish(pool: Pool, actor: Actor, id: number, revision: number, note: string) {
  return onAgent<{ number: number }>(pool, actor, id, 'agents.publish', async (client, row) => {
    if (row.status === 'archived') return archived
    if (row.draftRevision !== revision) return stale
    const parsed = await checked(client, actor, row.draft)
    if (!parsed.ok) return refused('invalid', Object.values(parsed.errors).join('. '), parsed.errors)
    return { ok: true, number: await freeze(client, actor, row, parsed.config, revision, note) }
  })
}

function move(pool: Pool, actor: Actor, id: number, from: Row['status'][], to: (row: Row) => Row['status'], error: string) {
  return onAgent(pool, actor, id, 'agents.publish', async (client, row) => {
    if (!from.includes(row.status)) return refused('state', error)
    await client.query(`update ai_callers set status = $2, archived_at = case when $2 = 'archived' then now() end where id = $1`, [row.id, to(row)])
    return { ok: true }
  })
}

export const pause = (pool: Pool, actor: Actor, id: number) => move(pool, actor, id, ['published'], () => 'paused', 'Only a live AI employee can be paused.')

export const resume = (pool: Pool, actor: Actor, id: number) => move(pool, actor, id, ['paused'], () => 'published', 'This AI employee is not paused.')

export const restore = (pool: Pool, actor: Actor, id: number) =>
  move(pool, actor, id, ['archived'], (row) => (row.publishedVersionId ? 'paused' : 'draft'), 'This AI employee is not archived.')

export function archive(pool: Pool, actor: Actor, id: number) {
  return onAgent(pool, actor, id, 'agents.publish', async (client, row) => {
    const { rowCount } = await client.query(`select 1 from calls where ai_caller_id = $1 and state in ('CREATED', 'QUEUED', 'RINGING', 'ACTIVE')`, [row.id])
    if (rowCount) return refused('busy', 'It is on a call. Try again when the call has ended.')
    await client.query(`update ai_callers set status = 'archived', archived_at = now() where id = $1`, [row.id])
    return { ok: true }
  })
}
