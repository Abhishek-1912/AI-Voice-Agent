import { eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { fail } from '@/lib/api'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { demoRequests } from '@/lib/db/schema'
import { isProductOwner } from '@/lib/product-owner'

/** For the product owner: remove a demo enquiry when the person asks. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() })
  const id = Number((await params).id)
  if (!session || !isProductOwner(session.user.id) || !session.user.twoFactorEnabled || !Number.isInteger(id)) return fail('Not found', 404)
  const removed = await db.delete(demoRequests).where(eq(demoRequests.id, id)).returning({ id: demoRequests.id })
  return removed.length ? Response.json({ deleted: true }) : fail('Not found', 404)
}
