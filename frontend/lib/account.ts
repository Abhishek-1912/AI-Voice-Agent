import 'server-only'
import { sql } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { log } from '@/lib/log'
import type { Outcome } from '@/lib/business-deletion'

const HOUR = 3_600_000
const wrong = new Map<string, number[]>() // wrong passwords per person, so a stolen session cannot guess for ever

/**
 * Removes a person's account at once. Refused while they are the only owner of any business, including
 * one waiting to be deleted, so that no business is ever left without an owner.
 */
export async function deleteAccount(user: { id: string; email: string }, password: string): Promise<Outcome> {
  const tries = (wrong.get(user.id) ?? []).filter((at) => Date.now() - at < HOUR)
  if (tries.length >= 5) return { ok: false, error: 'Too many wrong passwords. Try again in an hour.' }
  const {
    rows: [account],
  } = await db.execute<{ password: string | null }>(sql`select password from "account" where "userId" = ${user.id} and "providerId" = 'credential'`)
  const context = await auth.$context
  if (!account?.password || !password || !(await context.password.verify({ hash: account.password, password }))) {
    wrong.set(user.id, [...tries, Date.now()])
    return { ok: false, error: 'That password is not right.' }
  }

  const result = await db.transaction(async (tx): Promise<Outcome> => {
    // Every membership of every business this person is in, always locked in the same order.
    const { rows } = await tx.execute<{ workspace_id: number; user_id: string; role: string }>(sql`
      select workspace_id, user_id, role from memberships
      where workspace_id in (select workspace_id from memberships where user_id = ${user.id})
      order by workspace_id, user_id for update`)
    const alone = rows
      .filter((m) => m.user_id === user.id && m.role === 'owner')
      .filter((mine) => !rows.some((m) => m.workspace_id === mine.workspace_id && m.user_id !== user.id && m.role === 'owner'))
      .map((m) => m.workspace_id)
    if (alone.length) {
      const { rows: named } = await tx.execute<{ name: string; deletion_requested_at: Date | null }>(
        sql`select name, deletion_requested_at from workspaces where id in ${alone} order by id`,
      )
      const names = named.map((w) => (w.deletion_requested_at ? `${w.name} (waiting to be deleted)` : w.name)).join(', ')
      return { ok: false, error: `You are the only owner of ${names}. Make someone else an owner, or delete that business and wait for it to finish.` }
    }
    const email = user.email.toLowerCase()
    await tx.execute(sql`delete from invitations where lower(email) = ${email}`)
    // The activity record keeps what happened, without the address.
    await tx.execute(sql`
      update activity set detail = 'a deleted account'
      where action in ('Invited someone', 'Cancelled an invitation', 'Changed a role', 'Removed someone', 'Joined the team')
        and lower(split_part(detail, ' ', 1)) = ${email}`)
    await tx.execute(sql`delete from demo_requests where lower(email) = ${email}`)
    await tx.execute(sql`delete from "verification" where lower(identifier) = ${email} or value = ${user.id}`)
    // Sessions, the password and memberships go with the user row.
    await tx.execute(sql`delete from "user" where id = ${user.id}`)
    await tx.execute(sql`insert into account_deletions (user_id) values (${user.id})`)
    return { ok: true }
  })
  if (result.ok) log('info', 'account.deleted')
  return result
}
