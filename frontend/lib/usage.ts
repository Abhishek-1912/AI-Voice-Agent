import { and, desc, eq, isNotNull, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { calls, workspaces } from '@/lib/db/schema'

// Only calls the AI handled count. Calls typed in by hand have no session.
const aiCall = isNotNull(calls.sessionId)
const month = sql<string>`to_char(${calls.startedAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`
const thisMonth = sql`${month} = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')`
const totals = {
  calls: sql<number>`count(*)::int`,
  seconds: sql<number>`coalesce(sum(${calls.durationSec}), 0)::int`,
}

export const minutes = (seconds: number) => (seconds / 60).toFixed(1)

/** One business: the last 12 months, newest first. */
export function usageByMonth(workspaceId: number) {
  return db
    .select({ month, ...totals })
    .from(calls)
    .where(and(eq(calls.workspaceId, workspaceId), aiCall))
    .groupBy(sql`1`)
    .orderBy(sql`1 desc`)
    .limit(12)
}

/** One business: this month, split by AI caller. */
export function usageByCaller(workspaceId: number) {
  return db
    .select({ agent: calls.agent, ...totals })
    .from(calls)
    .where(and(eq(calls.workspaceId, workspaceId), aiCall, thisMonth))
    .groupBy(calls.agent)
    .orderBy(desc(totals.seconds))
}

/** Every business, for the product owner only. */
export function usageThisMonth() {
  return db
    .select({ id: workspaces.id, name: workspaces.name, ...totals })
    .from(calls)
    .innerJoin(workspaces, eq(workspaces.id, calls.workspaceId))
    .where(and(aiCall, thisMonth))
    .groupBy(workspaces.id, workspaces.name)
    .orderBy(desc(totals.seconds))
    .limit(200)
}
