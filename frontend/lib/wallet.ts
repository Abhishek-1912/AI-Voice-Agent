import { platformEnv } from '@/lib/platform-settings'
import 'server-only'
import { desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { walletEntries } from '@/lib/db/schema'
import { pricePerMinute } from '@/lib/money'

// Money in and out of a business's wallet, in paise. Entries are only added. The history holds no words of any call.

export async function balanceOf(workspaceId: number) {
  const [row] = await db
    .select({ paise: sql<string>`coalesce(sum(${walletEntries.amountPaise}), 0)` })
    .from(walletEntries)
    .where(eq(walletEntries.workspaceId, workspaceId))
  return Number(row.paise)
}

export const historyOf = (workspaceId: number, limit = 50) =>
  db
    .select({ id: walletEntries.id, paise: walletEntries.amountPaise, kind: walletEntries.kind, note: walletEntries.note, at: walletEntries.createdAt })
    .from(walletEntries)
    .where(eq(walletEntries.workspaceId, workspaceId))
    .orderBy(desc(walletEntries.id))
    .limit(limit)

export const priceFor = async (own: number | null) => pricePerMinute(own, await platformEnv())

export const kindNames: Record<string, string> = {
  welcome: 'Free credit for joining',
  payment: 'Payment received',
  payment_cancelled: 'Payment cancelled',
  credit: 'Free credit',
  call: 'Call',
}
