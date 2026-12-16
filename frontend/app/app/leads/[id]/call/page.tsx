import { and, eq } from 'drizzle-orm'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { buttonVariants } from '@/components/ui/button'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { TestCall } from '@/components/workspace/test-call'
import { channelAgent } from '@/lib/agents/channels'
import { db, pool } from '@/lib/db'
import { leads } from '@/lib/db/schema'
import { getAiCallers } from '@/lib/db/queries'
import { BLOCKED, isSuppressed } from '@/lib/suppression'
import { cn } from '@/lib/utils'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

export default async function CallLeadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ caller?: string }>
}) {
  const workspace = await requireWorkspace()
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) notFound()
  const [lead] = await db.select().from(leads).where(and(eq(leads.id, id), eq(leads.workspaceId, workspace.id)))
  if (!lead) notFound()

  const callers = (await getAiCallers()).filter((c) => c.status === 'published')
  const wanted = Number((await searchParams).caller)
  const first = await channelAgent(pool, workspace.id, 'browser')
  const caller = callers.find((c) => c.id === wanted) ?? callers.find((c) => c.id === first) ?? callers[0]
  const blocked = (await isSuppressed(pool, workspace.id, lead.phone))
    ? BLOCKED
    : lead.stage === 'Do Not Contact'
      ? 'This person asked not to be contacted.'
      : lead.consent !== 'Verified'
        ? 'This lead has no verified consent, so it cannot be called.'
        : ''

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader title={`Call ${lead.name}`} description={`${lead.phone}${lead.interest ? ` · ${lead.interest}` : ''}`} />
      <Panel title="Which AI employee?">
        {!caller ? (
          <p className="p-5 text-sm">
            <Link href="/app/agents" className="text-primary hover:underline">
              Publish an AI employee first
            </Link>
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 p-5">
              {callers.map((c) => (
                <Link
                  key={c.id}
                  aria-current={c.id === caller.id ? 'true' : undefined}
                  href={`/app/leads/${lead.id}/call?caller=${c.id}`}
                  className={cn(buttonVariants({ variant: c.id === caller.id ? 'default' : 'outline', size: 'sm' }))}
                >
                  {c.name}
                </Link>
              ))}
            </div>
            {blocked ? (
              <p role="alert" className="px-5 pb-5 text-sm text-destructive">
                {blocked}
              </p>
            ) : (
              <>
                <p className="px-5 pb-3 text-sm text-muted-foreground">
                  TEST MODE: a browser test where you play {lead.name}. No phone rings, and it is not counted as a real call.
                </p>
                <TestCall key={caller.id} callerId={caller.id} leadId={lead.id} />
              </>
            )}
          </>
        )}
      </Panel>
    </>
  )
}
