import type { Metadata } from 'next'
import { desc } from 'drizzle-orm'
import { headers } from 'next/headers'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Logo } from '@/components/logo'
import { DeleteButton } from '@/components/workspace/delete-button'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { demoRequests } from '@/lib/db/schema'
import { minutes, usageThisMonth } from '@/lib/usage'

export const metadata: Metadata = { title: 'Owner — UpliftCalls', robots: { index: false } }

// Only the product owner may see these; every other business gets "not found".
export default async function EnquiriesPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')
  if (session.user.id !== process.env.OWNER_USER_ID) notFound()

  const usage = await usageThisMonth()
  const rows = await db.select().from(demoRequests).orderBy(desc(demoRequests.createdAt)).limit(200)

  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-6 px-4 py-8 md:px-8">
      <div className="flex items-center justify-between gap-4">
        <Logo />
        <Link href="/app" className="text-sm text-primary hover:underline">
          Go to my business workspace
        </Link>
      </div>
      <PageHeader title="Minutes used this month" description="What each business used. Only you can see this." />
      <Panel>
        {usage.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">No calls this month.</p>}
        <ul className="divide-y divide-border">
          {usage.map((u) => (
            <li key={u.id} className="flex justify-between gap-4 px-5 py-3 text-sm">
              <span className="font-medium">{u.name}</span>
              <span className="text-muted-foreground">
                {u.calls} calls · {minutes(u.seconds)} min
              </span>
            </li>
          ))}
        </ul>
      </Panel>
      <PageHeader title="Demo enquiries" description="People who asked for a demo on the website. Only you can see this." />
      <Panel>
        {rows.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">No enquiries yet.</p>}
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 px-5 py-3 text-sm">
              <span className="font-medium">
                {r.name} · {r.business}
              </span>
              <span className="text-muted-foreground">
                {r.phone} · {r.email} · Calls a month: {r.volume || 'not said'}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {r.createdAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
              </span>
              <span className="self-end">
                <DeleteButton url={`/api/demo-requests/${r.id}`} label="Delete" confirmText="Delete this enquiry? This cannot be undone." />
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </main>
  )
}
