import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { workspaces } from '@/lib/db/schema'
import { log } from '@/lib/log'

/**
 * Gives the business a new enquiry link. The old one keeps working for keepOldHours, or stops at once with 0.
 * Only one old link is kept, so while one is still promised to work, another cannot be kept: returns false.
 */
export async function rotateWebhookKey(workspaceId: number, keepOldHours: 0 | 24) {
  const [changed] = await db
    .update(workspaces)
    .set({
      // In an update, the column names on the right still hold the old values.
      webhookKeyPrevious: keepOldHours ? sql`${workspaces.webhookKey}` : null,
      webhookPreviousExpiresAt: keepOldHours ? sql`now() + make_interval(hours => ${keepOldHours})` : null,
      webhookKey: randomUUID().replaceAll('-', ''),
      webhookRotatedAt: sql`now()`,
    })
    .where(
      and(
        eq(workspaces.id, workspaceId),
        keepOldHours ? or(isNull(workspaces.webhookPreviousExpiresAt), lte(workspaces.webhookPreviousExpiresAt, sql`now()`)) : undefined,
      ),
    )
    .returning({ id: workspaces.id })
  if (changed) log('info', 'webhook.rotated', { workspaceId, keepOldHours })
  return Boolean(changed)
}
