import 'server-only'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/lib/auth'

/** The one account that runs the product. Not a business owner: that is a role inside a business. */
export const isProductOwner = (userId: string) => Boolean(process.env.OWNER_USER_ID) && userId === process.env.OWNER_USER_ID

export async function productOwner() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session && isProductOwner(session.user.id) ? session.user : null
}

/** For pages. Signed out goes to sign-in; everyone else gets "not found". */
export async function requireProductOwner() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')
  if (!isProductOwner(session.user.id)) notFound()
}
