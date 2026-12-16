import 'server-only'
import { and, eq, gte, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { appointments, calls } from '@/lib/db/schema'

const zone = 'Asia/Kolkata'
const dayKey = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: zone })

/** One business's calls on each of the last 7 days in India, oldest first. Days without calls are 0. */
export async function callsByDay(workspaceId: number) {
  const now = Date.now()
  const days = Array.from({ length: 7 }, (_, i) => new Date(now - (6 - i) * 86_400_000))
  const day = sql<string>`to_char(${calls.startedAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`
  const rows = await db
    .select({ day, calls: sql<number>`count(*)::int` })
    .from(calls)
    .where(and(eq(calls.workspaceId, workspaceId), gte(day, dayKey(days[0]))))
    .groupBy(sql`1`)
  return days.map((date) => ({
    day: date.toLocaleDateString('en-IN', { weekday: 'short', timeZone: zone }),
    calls: rows.find((r) => r.day === dayKey(date))?.calls ?? 0,
  }))
}

/** One business's saved totals. Test calls made in the browser are counted. */
export async function businessTotals(workspaceId: number) {
  const [[call], [appointment]] = await Promise.all([
    db
      .select({
        calls: sql<number>`count(*)::int`,
        seconds: sql<number>`coalesce(sum(${calls.durationSec}), 0)::int`,
        qualified: sql<number>`count(*) filter (where ${calls.qualified})::int`,
        handoffs: sql<number>`count(*) filter (where ${calls.handoffReason} <> '')::int`,
      })
      .from(calls)
      .where(eq(calls.workspaceId, workspaceId)),
    db.select({ count: sql<number>`count(*)::int` }).from(appointments).where(eq(appointments.workspaceId, workspaceId)),
  ])
  return { ...call, appointments: appointment.count }
}

/** What the calls were about and how they went. Only calls the model could read are counted. */
export async function callAnalysis(workspaceId: number) {
  const count = async (column: typeof calls.intent | typeof calls.sentiment | typeof calls.outcomeCode) =>
    db
      .select({ name: sql<string>`${column}`, calls: sql<number>`count(*)::int` })
      .from(calls)
      .where(and(eq(calls.workspaceId, workspaceId), sql`${column} is not null`))
      .groupBy(column)
      .orderBy(sql`2 desc`, column)
  const [intent, sentiment, result, [score]] = await Promise.all([
    count(calls.intent),
    count(calls.sentiment),
    count(calls.outcomeCode),
    db
      .select({ average: sql<number | null>`round(avg(${calls.qualityScore}))::int`, scored: sql<number>`count(${calls.qualityScore})::int` })
      .from(calls)
      .where(eq(calls.workspaceId, workspaceId)),
  ])
  return { intent, sentiment, result, score }
}
