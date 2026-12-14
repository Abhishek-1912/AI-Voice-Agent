import Link from 'next/link'
import { StatusBadge } from '@/components/agents/header'
import { buttonVariants } from '@/components/ui/button'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { listAgents } from '@/lib/agents/queries'
import { can } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { requireWorkspace } from '@/lib/workspace'

export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const { role, id: org } = await requireWorkspace()
  const edit = can(role, 'callers.edit')
  const archived = (await searchParams).archived === '1'
  const agents = await listAgents(org, archived)

  return (
    <>
      <SameBusiness id={org} />
      <PageHeader
        title="AI employees"
        description="Each one has its own job, voice and rules."
        actions={
          <>
            <Link href={archived ? '/app/agents' : '/app/agents?archived=1'} className={cn(buttonVariants({ variant: 'outline', size: 'lg' }))}>
              {archived ? 'Hide archived' : 'Show archived'}
            </Link>
            {edit && (
              <Link href="/app/agents/new" className={cn(buttonVariants({ size: 'lg' }))}>
                New employee
              </Link>
            )}
          </>
        }
      />
      {!agents.length && (
        <Panel>
          <p className="p-5 text-sm">
            {edit ? (
              <Link href="/app/agents/new" className="text-primary hover:underline">
                Create your first AI employee
              </Link>
            ) : (
              'No AI employees yet. An owner or admin can create one.'
            )}
          </p>
        </Panel>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {agents.map((agent) => (
          <Link key={agent.id} href={`/app/agents/${agent.id}`} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 hover:border-ring">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-semibold break-words">{agent.draft.name}</h2>
              <StatusBadge status={agent.status} />
            </div>
            <p className="text-sm text-muted-foreground">{[agent.draft.role, agent.draft.language].filter(Boolean).join(' · ')}</p>
            {agent.unpublished && (
              <span>
                <Badge tone="signal">Unpublished changes</Badge>
              </span>
            )}
            <p className="mt-auto text-xs text-muted-foreground">{`${agent.calls} ${agent.calls === 1 ? 'call' : 'calls'} · ${agent.minutes} min in 7 days`}</p>
          </Link>
        ))}
      </div>
    </>
  )
}
