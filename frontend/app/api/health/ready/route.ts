import { sql } from 'drizzle-orm'
import { connection } from 'next/server'
import { db } from '@/lib/db'
import { jobCounts, STALLED_SECONDS } from '@/lib/job-counts'
import { log } from '@/lib/log'
import { voice } from '@/lib/voice'

/** Can it serve people? The database is required; without the voice service only calls fail. */
export async function GET() {
  await connection()
  let migration: string
  let queue: string
  try {
    const { rows } = await db.execute<{ name: string }>(sql`select name from schema_migrations order by name desc limit 1`)
    migration = rows[0].name
    queue = (await jobCounts()).oldestWaiting > STALLED_SECONDS ? 'stalled' : 'ok'
  } catch (error) {
    log('error', 'health.database', { error })
    return Response.json({ status: 'down', database: 'unreachable' }, { status: 503 })
  }
  const answer = await voice('/health/ready', { timeout: 3000 }).catch(() => null)
  const state = answer?.ok ? 'ok' : 'unreachable'
  return Response.json({ status: answer?.ok && queue === 'ok' ? 'ok' : 'degraded', database: 'ok', queue, voice: state, migration })
}
