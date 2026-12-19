import 'server-only'
import { asc, eq, sql } from 'drizzle-orm'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { memberships, walletEntries, workspaces } from '@/lib/db/schema'
import { welcomePaise } from '@/lib/money'
import { platformEnv } from '@/lib/platform-settings'
import type { Role } from '@/lib/permissions'

/** Which of the person's businesses they are working in. Only ever trusted if they are a member of it. */
const ORG_COOKIE = 'org'

export async function chooseWorkspace(id: number) {
  ;(await cookies()).set(ORG_COOKIE, String(id), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.BETTER_AUTH_URL?.startsWith('https://') ?? false,
    maxAge: 365 * 24 * 3600,
  })
}

const membershipsOf = (userId: string) =>
  db
    .select({ id: workspaces.id, name: workspaces.name, role: memberships.role, deleting: workspaces.deletionRequestedAt, blocked: workspaces.blockedAt })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(memberships.createdAt), asc(workspaces.id))

/** A person with no business gets their own. */
async function createFirstWorkspace(userId: string, email: string, businessName: string) {
  const credit = welcomePaise(await platformEnv())
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`)
    const [existing] = await tx.select({ id: memberships.workspaceId }).from(memberships).where(eq(memberships.userId, userId)).limit(1)
    if (existing) return
    const [workspace] = await tx
      .insert(workspaces)
      .values({ ownerId: userId, name: businessName.trim().slice(0, 120) || 'My business' })
      .returning({ id: workspaces.id })
    await tx.insert(memberships).values({ workspaceId: workspace.id, userId, role: 'owner' })
    if (credit <= 0) return
    // Free credit for joining, once per email address: not again for a later business or a new account.
    const { rows: first } = await tx.execute(sql`
      insert into welcome_grants (email_hash) values (encode(sha256(convert_to(lower(${email}), 'UTF8')), 'hex'))
      on conflict do nothing returning email_hash`)
    if (first.length) await tx.insert(walletEntries).values({ workspaceId: workspace.id, amountPaise: credit, kind: 'welcome', ref: String(workspace.id) })
  })
}

/**
 * The signed-in person, the business they are working in and their role there. Every read and write of
 * customer data must take the workspace id from here, never from the browser.
 */
export const requireWorkspace = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')

  const { id: userId, name, email, businessName } = session.user
  let all = await membershipsOf(userId)
  if (all.length === 0) {
    await createFirstWorkspace(userId, email, businessName)
    all = await membershipsOf(userId)
  }
  // A business waiting to be deleted cannot be used by anyone.
  const mine = all.filter((m) => !m.deleting)
  if (mine.length === 0) redirect('/account')
  const chosen = Number((await cookies()).get(ORG_COOKIE)?.value)
  const current = mine.find((m) => m.id === chosen) ?? mine[0]

  return { id: current.id, name: current.name, role: current.role as Role, blocked: current.blocked !== null, userId, userName: name, organizations: mine }
})

export const SWITCHED = 'You switched business in another tab. Reload this page.'

/**
 * For changes. The choice of business is a cookie that every tab shares, so each form also says which business it
 * was drawn for (OrgField). Returns nothing when the two differ: the change must then be refused.
 */
export async function workspaceFor(form: FormData) {
  const workspace = await requireWorkspace()
  return Number(form.get('org')) === workspace.id ? workspace : null
}
