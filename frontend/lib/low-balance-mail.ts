// Tells the owners that the wallet is nearly empty. No words from any call go into the email.
import { platformEnv } from '@/lib/platform-settings'
import { eq } from 'drizzle-orm'
import { db, pool } from '@/lib/db'
import { workspaces } from '@/lib/db/schema'
import { JobError, type Job } from '@/lib/jobs'
import { sendMail } from '@/lib/mailer'
import { affordableSeconds, lowBalanceBelow, pricePerMinute, rupees } from '@/lib/money'
import { balanceOf } from '@/lib/wallet'

export async function lowBalanceMail(job: Job) {
  const [business] = await db
    .select({ name: workspaces.name, price: workspaces.pricePaisePerMinute, deleting: workspaces.deletionRequestedAt })
    .from(workspaces)
    .where(eq(workspaces.id, job.workspaceId))
  if (!business || business.deleting) return
  const env = await platformEnv()
  const price = pricePerMinute(business.price, env)
  const balance = await balanceOf(job.workspaceId)
  // Topped up since the call: nothing to warn about.
  if (price <= 0 || balance >= lowBalanceBelow(price, env)) return

  const { rows: owners } = await pool.query<{ email: string }>(
    `select u.email from memberships m join "user" u on u.id = m.user_id where m.workspace_id = $1 and m.role = 'owner'`,
    [job.workspaceId],
  )
  const minutes = Math.floor(affordableSeconds(balance, price) / 60)
  const site = process.env.BETTER_AUTH_URL
  const text = [
    balance > 0 ? 'Your wallet is running low.' : 'Your wallet is empty, so new calls are being refused.',
    '',
    `Balance: ${rupees(Math.max(balance, 0))} (about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} of calls at ${rupees(price)} a minute)`,
    'Calls stop when the balance reaches zero.',
    '',
    `Add money: ${site}/app/billing`,
  ].join('\n')
  const subject = `Low wallet balance: ${business.name}`
  let sent = 0
  for (const { email } of owners) if (await sendMail({ to: email, subject, text }).catch(() => false)) sent++
  if (owners.length && !sent) throw new JobError('the email could not be sent')
}

/** Could not be sent: the next call that finds the balance low sends it again. */
export async function giveUpLowBalance(job: Job) {
  await db.update(workspaces).set({ lowBalanceMailed: false }).where(eq(workspaces.id, job.workspaceId))
}
