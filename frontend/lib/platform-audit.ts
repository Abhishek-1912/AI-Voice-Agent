// What the platform owner did. Written in the same transaction as the change, so neither happens without the other.
import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'

type Runner = Pick<typeof db, 'execute'>
type Entry = { action: string; reason: string; workspaceId?: number; before?: object; after?: object }

export async function audit(tx: Runner, actor: { id: string; email: string }, entry: Entry) {
  await tx.execute(sql`
    insert into platform_audit (actor_id, actor_email, action, workspace_id, before, after, reason)
    values (${actor.id}, ${actor.email}, ${entry.action}, ${entry.workspaceId ?? null},
      ${entry.before ? JSON.stringify(entry.before) : null}::jsonb, ${entry.after ? JSON.stringify(entry.after) : null}::jsonb, ${entry.reason})`)
}

export async function auditList(limit = 200) {
  const { rows } = await db.execute<{
    id: string
    who: string
    action: string
    business: string | null
    workspaceId: number | null
    before: unknown
    after: unknown
    reason: string
    at: string
  }>(sql`
    select a.id, a.actor_email as who, a.action, w.name as business, a.workspace_id as "workspaceId", a.before, a.after, a.reason,
      to_char(a.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') as at
    from platform_audit a left join workspaces w on w.id = a.workspace_id
    order by a.id desc limit ${limit}`)
  return rows
}
