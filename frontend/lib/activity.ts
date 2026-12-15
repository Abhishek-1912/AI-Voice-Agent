// The activity record: who changed what in a business. It never holds the words of a call, or a customer's name or number.
import 'server-only'
import { pool } from '@/lib/db'
import { log } from '@/lib/log'

/** Called after a change has been made, so it never stops the change: a failure is only logged. */
export async function record(workspaceId: number, userId: string, action: string, detail = '') {
  try {
    await pool.query('insert into activity (workspace_id, user_id, action, detail) values ($1, $2, $3, $4)', [workspaceId, userId, action, detail])
  } catch (error) {
    log('error', 'activity.not_recorded', { workspaceId, reason: (error as Error).name })
  }
}

export async function recentActivity(workspaceId: number, limit: number) {
  const { rows } = await pool.query<{ id: string; who: string | null; action: string; detail: string; at: Date }>(
    `select a.id, u.name as who, a.action, a.detail, a.created_at as at
     from activity a left join "user" u on u.id = a.user_id
     where a.workspace_id = $1 order by a.id desc limit $2`,
    [workspaceId, limit],
  )
  return rows
}
