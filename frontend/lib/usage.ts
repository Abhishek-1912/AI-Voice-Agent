import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { usageEvents, workspaces } from '@/lib/db/schema'

// One record per connected call, written by the server. It stays when the call itself is deleted.
const month = sql<string>`to_char(${usageEvents.startedAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`
const thisMonth = sql`${month} = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')`
const totals = {
  calls: sql<number>`count(*)::int`,
  seconds: sql<number>`coalesce(sum(${usageEvents.seconds}), 0)::int`,
}

export const minutes = (seconds: number) => (seconds / 60).toFixed(1)

/** One business: the last 12 months, newest first. */
export function usageByMonth(workspaceId: number) {
  return db
    .select({ month, ...totals })
    .from(usageEvents)
    .where(eq(usageEvents.workspaceId, workspaceId))
    .groupBy(sql`1`)
    .orderBy(sql`1 desc`)
    .limit(12)
}

/** One business: this month, split by AI caller. */
export function usageByCaller(workspaceId: number) {
  return db
    .select({ agent: usageEvents.agent, ...totals })
    .from(usageEvents)
    .where(and(eq(usageEvents.workspaceId, workspaceId), thisMonth))
    .groupBy(usageEvents.agent)
    .orderBy(desc(totals.seconds))
}

/** Every business, for the product owner only. */
export function usageThisMonth() {
  return db
    .select({ id: workspaces.id, name: workspaces.name, ...totals })
    .from(usageEvents)
    .innerJoin(workspaces, eq(workspaces.id, usageEvents.workspaceId))
    .where(thisMonth)
    .groupBy(workspaces.id, workspaces.name)
    .orderBy(desc(totals.seconds))
    .limit(200)
}
