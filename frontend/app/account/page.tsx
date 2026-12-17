import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { keepBusiness, removeAccount } from '@/app/actions/account'
import { NameForm, PasswordForm } from '@/components/account/settings-forms'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { auth } from '@/lib/auth'
import { waitingForDeletion } from '@/lib/business-deletion'

export const metadata: Metadata = { title: 'Account — UpliftCalls', robots: { index: false } }

// Outside /app on purpose: it must work for someone whose only business is waiting to be deleted.
export default async function AccountPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')
  const waiting = await waitingForDeletion(session.user.id)

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-4 py-8">
      <div className="flex items-center justify-between gap-4">
        <Logo />
        <Link href="/app" className="text-sm text-primary hover:underline">
          Go to my business
        </Link>
      </div>
      <PageHeader title="Account" description={session.user.email} />
      {waiting.length > 0 && (
        <Panel title="Waiting to be deleted">
          <ul className="divide-y divide-border">
            {waiting.map((b) => (
              <li key={b.id} className="flex flex-col gap-3 px-5 py-4 text-sm">
                <p>
                  <span className="font-medium">{b.name}</span> is removed for good after{' '}
                  {b.purgeAfter.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}. Calls are
                  stopped.
                </p>
                {b.role === 'owner' && b.purgeAfter > new Date() ? (
                  <ActionForm action={keepBusiness} className="flex flex-wrap items-center gap-3">
                    <input type="hidden" name="workspaceId" value={b.id} />
                    <Button type="submit" variant="outline" size="sm">
                      Keep this business
                    </Button>
                  </ActionForm>
                ) : (
                  <p className="text-muted-foreground">{b.role === 'owner' ? 'It can no longer be kept.' : 'Only an owner can stop this.'}</p>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Your details">
        <NameForm name={session.user.name} />
      </Panel>
      <Panel title="Password">
        <PasswordForm />
      </Panel>
      <Panel title="Delete my account">
        <ActionForm action={removeAccount} className="flex flex-col gap-3 p-5">
          <p className="text-sm text-muted-foreground">
            Your name, email and sign-in are removed at once and cannot be brought back. Businesses you share stay with their other people.
          </p>
          <Field label="Your password" name="password" type="password" required autoComplete="current-password" />
          <Button type="submit" variant="destructive" size="lg">
            Delete my account
          </Button>
        </ActionForm>
      </Panel>
    </main>
  )
}
