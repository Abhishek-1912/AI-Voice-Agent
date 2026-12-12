import 'server-only'
import { eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { workspaces } from '@/lib/db/schema'

/**
 * The signed-in user's business. Every read and write of customer data must take the workspace id
 * from here, never from the browser.
 */
export const requireWorkspace = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')

  const { id: ownerId, name, businessName } = session.user
  await db
    .insert(workspaces)
    .values({ ownerId, name: businessName.trim().slice(0, 120) || 'My business' })
    .onConflictDoNothing({ target: workspaces.ownerId })
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.ownerId, ownerId))

  return { id: workspace.id, name: workspace.name, userName: name }
})
