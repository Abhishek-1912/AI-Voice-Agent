import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { removeQueuedRecordings } from '@/lib/deletion'

/** How long recordings and the words of a call are kept. The privacy notice shows the same number. */
export const RETENTION_DAYS = Number(process.env.RETENTION_DAYS) || 90

/** Removes what was said on old calls. The date, length and contact stay as the business's call list. */
export async function applyRetention() {
  await db.execute(sql`
    with old as (
      update calls set transcript = '[]', summary = ${`Removed after ${RETENTION_DAYS} days.`}, fields = '[]',
        content_deleted_at = now(), recording_deleted_at = coalesce(recording_deleted_at, now())
      where content_deleted_at is null
        and started_at < now() - make_interval(days => ${RETENTION_DAYS}::int)
        and (state is null or state in ('COMPLETED', 'FAILED', 'CANCELLED'))
      returning session_id)
    insert into pending_deletions (session_id) select session_id from old where session_id is not null
    on conflict do nothing`)
  await removeQueuedRecordings()
}
