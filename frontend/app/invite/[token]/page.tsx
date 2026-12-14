import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { joinTeam } from '@/app/actions/team'
import { Logo } from '@/components/logo'
import { Button, buttonVariants } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { auth } from '@/lib/auth'
import { findInvitation } from '@/lib/team'

export const metadata: Metadata = { title: 'Invitation — UpliftCalls', robots: { index: false }, referrer: 'no-referrer' }

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const session = await auth.api.getSession({ headers: await headers() })
  const invitation = await findInvitation(token)
  const next = encodeURIComponent(`/invite/${token}`)

  return (
    <main data-auth-card className="mx-auto my-auto flex w-[calc(100%-2rem)] max-w-md flex-col gap-4 rounded-2xl border border-border bg-card p-7 shadow-xl shadow-ink/5">
      <Link href="/" aria-label="UpliftCalls home">
        <Logo />
      </Link>
      {!invitation ? (
        <p className="text-sm">This invitation is no longer valid. Ask for a new one.</p>
      ) : (
        <>
          <h1 className="text-2xl font-semibold tracking-tight">Join {invitation.business}</h1>
          <p className="text-sm">You are invited as {invitation.role}.</p>
          {!session ? (
            <>
              <p className="text-sm text-muted-foreground">Use the email address the invitation was sent to.</p>
              <Link href={`/signup?next=${next}`} className={buttonVariants({ size: 'lg' })}>
                Create an account
              </Link>
              <Link href={`/login?next=${next}`} className="text-sm text-primary hover:underline">
                I already have an account
              </Link>
            </>
          ) : session.user.email.toLowerCase() !== invitation.email ? (
            <p className="text-sm">This invitation was sent to another email address. Sign out and sign in with that one.</p>
          ) : (
            <ActionForm action={joinTeam} className="flex flex-col gap-3">
              <input type="hidden" name="token" value={token} />
              <Button type="submit" size="lg">
                Join
              </Button>
            </ActionForm>
          )}
        </>
      )}
    </main>
  )
}
