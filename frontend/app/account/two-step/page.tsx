import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { TwoStep } from '@/components/auth/two-step'
import { Logo } from '@/components/logo'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { auth } from '@/lib/auth'

export const metadata: Metadata = { title: 'Two-step login — UpliftCalls', robots: { index: false } }

export default async function TwoStepPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-4 py-8">
      <div className="flex items-center justify-between gap-4">
        <Logo />
        <Link href="/app" className="text-sm text-primary hover:underline">
          Go to my business
        </Link>
      </div>
      <PageHeader title="Two-step login" description="After your password, a code from an app on your phone." />
      <Panel title={session.user.twoFactorEnabled ? 'It is on' : 'Turn it on'}>
        <TwoStep enabled={Boolean(session.user.twoFactorEnabled)} />
      </Panel>
    </main>
  )
}
