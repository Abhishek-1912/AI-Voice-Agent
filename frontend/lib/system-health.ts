// What the Super Admin sees about the running system. Names and states only: never a key or a password.
import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { jobCounts, STALLED_SECONDS } from '@/lib/job-counts'
import { voice } from '@/lib/voice'

type Ready = { status?: string; redis?: string; workers?: number; activeCalls?: number; maxCalls?: number; unreportedCalls?: number; problems?: number }
export type ProviderStatus = { kind: string; name: string; model: string; configured: boolean }

const ask = <T>(path: string) => voice(path, { timeout: 3000 }).then((r) => r.json() as Promise<T>).catch(() => null)

export async function systemHealth() {
  const {
    rows: [database],
  } = await db.execute<{ migration: string; hooks: number; failing: number }>(sql`
    select (select name from schema_migrations order by name desc limit 1) as migration,
      (select count(*) from outgoing_events)::int as hooks,
      (select count(*) from outgoing_hooks where last_ok = false)::int as failing`)
  const jobs = await jobCounts()
  const ready = await ask<Ready>('/health/ready')
  const providers = (await ask<{ providers?: ProviderStatus[] }>('/live/providers'))?.providers ?? null
  return { database, jobs, stalled: jobs.oldestWaiting > STALLED_SECONDS, ready, providers }
}
