// The Do Not Call list. It is checked on the server before any call, and it outlives the lead.
import type { Pool } from 'pg'
import { internationalNumber } from './contact-links.ts'
import { can } from './permissions.ts'

type Runner = { query: Pool['query'] }
type Actor = { workspaceId: number; userId: string | null; role: string }
type Result = { ok: true } | { ok: false; error: string }

export const BLOCKED = 'This number is on your Do Not Call list.'

/** One spelling per number, so 98765 43210 and +919876543210 are the same person. */
export const phoneKey = (phone: string) => internationalNumber(phone) ?? phone.replace(/\D/g, '')

export async function suppress(db: Runner, actor: Actor, phone: string, source: string, reason = '') {
  const key = phoneKey(phone)
  if (!key) return
  await db.query('insert into suppressions (workspace_id, phone, source, reason, added_by) values ($1, $2, $3, $4, $5) on conflict do nothing', [
    actor.workspaceId,
    key,
    source,
    reason,
    actor.userId,
  ])
}

export async function isSuppressed(db: Runner, workspaceId: number, phone: string) {
  const { rows } = await db.query('select 1 from suppressions where workspace_id = $1 and phone = $2 and removed_at is null', [workspaceId, phoneKey(phone)])
  return rows.length > 0
}

export async function suppressedNumbers(db: Runner, workspaceId: number) {
  const { rows } = await db.query<{ phone: string }>('select phone from suppressions where workspace_id = $1 and removed_at is null', [workspaceId])
  return new Set(rows.map((r) => r.phone))
}

export async function list(db: Runner, workspaceId: number) {
  const { rows } = await db.query<{ id: string; phone: string; source: string; reason: string; who: string | null; addedAt: Date }>(
    `select s.id, s.phone, s.source, s.reason, u.name as who, s.added_at as "addedAt"
     from suppressions s left join "user" u on u.id = s.added_by
     where s.workspace_id = $1 and s.removed_at is null order by s.id desc`,
    [workspaceId],
  )
  return rows
}

/** Anyone in the business may add a number: stopping calls must always be easy. */
export async function addNumber(db: Runner, actor: Actor, phone: string, reason: string): Promise<Result> {
  if (!internationalNumber(phone)) return { ok: false, error: 'Enter a valid phone number.' }
  if (reason.length > 200) return { ok: false, error: 'Keep the note under 200 characters.' }
  await suppress(db, actor, phone, 'added_by_hand', reason.trim())
  return { ok: true }
}

export async function remove(db: Runner, actor: Actor, id: string | number, reason: string): Promise<Result> {
  if (!can(actor.role, 'suppression.remove')) return { ok: false, error: 'Only an owner or admin can take a number off the list.' }
  const why = reason.trim()
  if (!why || why.length > 200) return { ok: false, error: 'Say why, in under 200 characters.' }
  const { rowCount } = await db.query(
    'update suppressions set removed_at = now(), removed_by = $3, removed_reason = $4 where id = $1 and workspace_id = $2 and removed_at is null',
    [id, actor.workspaceId, actor.userId, why],
  )
  return rowCount ? { ok: true } : { ok: false, error: 'That number is not on your list.' }
}

/** A lead's stage. "Do Not Contact" also puts the number on the list; a listed number cannot be moved away from it. */
export async function setStage(pool: Pool, actor: Actor, leadId: number, stage: string): Promise<Result> {
  const { rows } = await pool.query<{ phone: string }>('select phone from leads where id = $1 and workspace_id = $2', [leadId, actor.workspaceId])
  const lead = rows[0]
  if (!lead) return { ok: false, error: 'Lead not found.' }
  if (stage === 'Do Not Contact') await suppress(pool, actor, lead.phone, 'lead_stage')
  else if (await isSuppressed(pool, actor.workspaceId, lead.phone))
    return { ok: false, error: `${BLOCKED} An owner or admin can take it off first.` }
  await pool.query('update leads set stage = $3, last_activity = $4, updated_at = now() where id = $1 and workspace_id = $2', [
    leadId,
    actor.workspaceId,
    stage,
    `Stage → ${stage}`,
  ])
  return { ok: true }
}
