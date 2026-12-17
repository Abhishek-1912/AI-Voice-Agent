import 'server-only'
import { and, eq, gte, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { patternsOf } from '@/lib/call-patterns'
import { appointments, calls, workspaces } from '@/lib/db/schema'

const zone = 'Asia/Kolkata'
const dayKey = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: zone })

/** One business's real calls on each of the last 7 days in India, oldest first. Test calls are left out. */
export async function callsByDay(workspaceId: number) {
  const now = Date.now()
  const days = Array.from({ length: 7 }, (_, i) => new Date(now - (6 - i) * 86_400_000))
  const day = sql<string>`to_char(${calls.startedAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`
  const rows = await db
    .select({ day, calls: sql<number>`count(*)::int` })
    .from(calls)
    .where(and(eq(calls.workspaceId, workspaceId), eq(calls.isTest, false), gte(day, dayKey(days[0]))))
    .groupBy(sql`1`)
  return days.map((date) => ({
    day: date.toLocaleDateString('en-IN', { weekday: 'short', timeZone: zone }),
    calls: rows.find((r) => r.day === dayKey(date))?.calls ?? 0,
  }))
}

/** One business's totals for real calls. Test calls are only counted on their own, as `tests`. */
export async function businessTotals(workspaceId: number) {
  const real = sql`not ${calls.isTest}`
  const [[call], [appointment]] = await Promise.all([
    db
      .select({
        calls: sql<number>`count(*) filter (where ${real})::int`,
        tests: sql<number>`count(*) filter (where ${calls.isTest})::int`,
        seconds: sql<number>`coalesce(sum(${calls.durationSec}) filter (where ${real}), 0)::int`,
        qualified: sql<number>`count(*) filter (where ${real} and ${calls.qualified})::int`,
        handoffs: sql<number>`count(*) filter (where ${real} and ${calls.handoffReason} <> '')::int`,
      })
      .from(calls)
      .where(eq(calls.workspaceId, workspaceId)),
    db.select({ count: sql<number>`count(*)::int` }).from(appointments).where(eq(appointments.workspaceId, workspaceId)),
  ])
  return { ...call, appointments: appointment.count }
}

/** What real calls were about and how they went. Only calls the model could read are counted; test calls are left out. */
export async function callAnalysis(workspaceId: number) {
  const count = async (column: typeof calls.intent | typeof calls.sentiment | typeof calls.outcomeCode) =>
    db
      .select({ name: sql<string>`${column}`, calls: sql<number>`count(*)::int` })
      .from(calls)
      .where(and(eq(calls.workspaceId, workspaceId), eq(calls.isTest, false), sql`${column} is not null`))
      .groupBy(column)
      .orderBy(sql`2 desc`, column)
  const [intent, sentiment, result, [score]] = await Promise.all([
    count(calls.intent),
    count(calls.sentiment),
    count(calls.outcomeCode),
    db
      .select({ average: sql<number | null>`round(avg(${calls.qualityScore}))::int`, scored: sql<number>`count(${calls.qualityScore})::int` })
      .from(calls)
      .where(and(eq(calls.workspaceId, workspaceId), eq(calls.isTest, false))),
  ])
  return { intent, sentiment, result, score }
}

export const PATTERN_DAYS = 30
const PATTERN_ROWS = 20_000

/** When people phoned one business, and who phoned again, over the last 30 days. Real calls that came in; test calls and calls out are left out. */
export async function callPatterns(workspaceId: number) {
  const since = new Date(Date.now() - PATTERN_DAYS * 86_400_000)
  const [rows, [hours]] = await Promise.all([
    db
      .select({ startedAt: calls.startedAt, phone: calls.phone, contact: calls.contact })
      .from(calls)
      .where(and(eq(calls.workspaceId, workspaceId), eq(calls.isTest, false), eq(calls.direction, 'Inbound'), gte(calls.startedAt, since)))
      .limit(PATTERN_ROWS),
    db.select({ opens: workspaces.opens, closes: workspaces.closes, closedDays: workspaces.closedDays }).from(workspaces).where(eq(workspaces.id, workspaceId)),
  ])
  return { ...patternsOf(rows, hours), opens: hours.opens, closes: hours.closes }
}
