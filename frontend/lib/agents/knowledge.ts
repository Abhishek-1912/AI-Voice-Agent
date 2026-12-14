// The knowledge library of a business. An employee ticks items in its draft; publishing freezes their text.
// Plain database access, so it can also be used and tested outside the website.
import type { Pool, PoolClient } from 'pg'
import { can } from '../permissions.ts'
import type { AgentConfig } from './config.ts'
import type { Actor } from './lifecycle.ts'

export const MAX_ITEMS = 200
export const kinds = { note: 'Note', faq: 'Question and answer' } as const
export type Kind = keyof typeof kinds
export type Item = { id: number; kind: Kind; title: string; content: string }

type Run = Pick<Pool | PoolClient, 'query'>

export async function listItems(db: Run, workspaceId: number) {
  const { rows } = await db.query<Item>('select id, kind, title, content from knowledge_items where workspace_id = $1 order by id', [workspaceId])
  return rows
}

/** The settings with the text of the ticked items filled in. Ids that are gone, or are another business's, are left out. */
export function fill(config: AgentConfig, items: Item[]): AgentConfig {
  const found = (config.knowledgeIds ?? []).flatMap((id) => items.filter((i) => i.id === id))
  return { ...config, knowledgeIds: found.map((i) => i.id), knowledge: found.map(({ title, content }) => ({ title, content })) }
}

export async function withKnowledge(db: Run, workspaceId: number, config: AgentConfig) {
  return fill(config, config.knowledgeIds?.length ? await listItems(db, workspaceId) : [])
}

type Saved = { ok: true } | { ok: false; error: string }
const forbidden: Saved = { ok: false, error: 'Only an owner or admin can do this.' }
const missing: Saved = { ok: false, error: 'That knowledge item was not found.' }

/** Adds an item, or changes the one with this id. Published employees keep the text they have. */
export async function saveItem(db: Run, actor: Actor, item: { id?: number; kind: string; title: string; content: string }): Promise<Saved> {
  if (!can(actor.role, 'callers.edit')) return forbidden
  const title = item.title.trim()
  const content = item.content.trim()
  if (!Object.hasOwn(kinds, item.kind)) return { ok: false, error: 'Choose a note or a question and answer.' }
  if (!title || title.length > 160) return { ok: false, error: 'Write a title of up to 160 characters.' }
  if (!content || content.length > 4000) return { ok: false, error: 'Write a text of up to 4000 characters.' }
  if (item.id === undefined) {
    const { rowCount } = await db.query(
      `insert into knowledge_items (workspace_id, kind, title, content, created_by)
       select $1, $2, $3, $4, $5 where (select count(*) from knowledge_items where workspace_id = $1) < ${MAX_ITEMS}`,
      [actor.workspaceId, item.kind, title, content, actor.userId],
    )
    return rowCount ? { ok: true } : { ok: false, error: `The library can hold ${MAX_ITEMS} items.` }
  }
  const { rowCount } = await db.query(
    'update knowledge_items set kind = $3, title = $4, content = $5, updated_at = now() where id = $1 and workspace_id = $2',
    [item.id, actor.workspaceId, item.kind, title, content],
  )
  return rowCount ? { ok: true } : missing
}

export async function deleteItem(db: Run, actor: Actor, id: number): Promise<Saved> {
  if (!can(actor.role, 'callers.edit')) return forbidden
  const { rowCount } = await db.query('delete from knowledge_items where id = $1 and workspace_id = $2', [id, actor.workspaceId])
  return rowCount ? { ok: true } : missing
}
