import 'server-only'
import { pool } from '@/lib/db'

export type Totals = {
  calls: number
  connected: number
  seconds: number
  bookings: number
  qualified: number
  handoffs: number
  failed: number
  /** Average seconds from the caller stopping to the AI starting to speak, or null when not measured. */
  reply: number | null
}

/** What one employee did in the last days, in all and by version. Calls typed in by hand are not counted. */
export async function performance(workspaceId: number, agentId: number, days: number, tests: boolean) {
  const { rows } = await pool.query<Totals & { version: string | null }>(
    `select c.agent_version as version,
       count(*)::int as calls,
       count(*) filter (where c.duration_sec > 0)::int as connected,
       coalesce(sum(c.duration_sec), 0)::int as seconds,
       count(*) filter (where exists (select 1 from appointments p
         where p.workspace_id = c.workspace_id and p.session_id = c.session_id and p.status <> 'Cancelled'))::int as bookings,
       count(*) filter (where c.qualified)::int as qualified,
       count(*) filter (where c.handoff_reason <> '')::int as handoffs,
       count(*) filter (where c.state = 'FAILED')::int as failed,
       (sum((c.metrics->'reply'->>'average')::float * (c.metrics->'reply'->>'count')::int)
         / nullif(sum((c.metrics->'reply'->>'count')::int), 0))::float as reply
     from calls c
     where c.workspace_id = $1 and c.ai_caller_id = $2 and c.state is not null and ($4 or not c.is_test)
       and c.started_at >= now() - make_interval(days => $3)
     group by grouping sets ((), (c.agent_version))`,
    [workspaceId, agentId, days, tests],
  )
  // The row without a version is the total. "draft" sorts after the numbered versions.
  const total = rows.find((r) => r.version === null)!
  const byVersion = rows.filter((r) => r.version !== null).sort((a, b) => b.version!.localeCompare(a.version!, 'en', { numeric: true }))
  return { total, byVersion }
}
