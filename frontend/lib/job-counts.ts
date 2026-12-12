import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'

/** A job this long overdue means nothing is taking jobs. */
export const STALLED_SECONDS = 300

export async function jobCounts() {
  const { rows } = await db.execute<{ status: string; n: number }>(sql`select status, count(*)::int as n from jobs group by status`)
  const {
    rows: [{ oldest }],
  } = await db.execute<{ oldest: number }>(sql`
    select coalesce(extract(epoch from now() - min(run_after)), 0)::int as oldest from jobs where status = 'queued' and run_after <= now()`)
  return { byStatus: rows, oldestWaiting: oldest }
}
