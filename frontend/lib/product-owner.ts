import 'server-only'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { needsTwoStep } from '@/lib/two-step-rule'

/** The one account that runs the product. Not a business owner: that is a role inside a business. */
export const isProductOwner = (userId: string) => Boolean(process.env.OWNER_USER_ID) && userId === process.env.OWNER_USER_ID

/** Who may change things from the dashboard: the owner, signed in with two-step login. */
export async function productOwner() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session && isProductOwner(session.user.id) && (session.user.twoFactorEnabled || !needsTwoStep()) ? session.user : null
}

/** For pages. Signed out goes to sign-in; everyone else gets "not found"; the owner first turns two-step login on. */
export async function requireProductOwner() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')
  if (!isProductOwner(session.user.id)) notFound()
  if (!session.user.twoFactorEnabled && needsTwoStep()) redirect('/account/two-step')
}
