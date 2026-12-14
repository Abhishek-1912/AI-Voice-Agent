import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AgentHeader } from '@/components/agents/header'
import { Basics, Capabilities, Channels, Handoff, Instructions, KnowledgeTab, Versions, VoiceTab } from '@/components/agents/tabs'
import { buttonVariants } from '@/components/ui/button'
import { Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { TestCall } from '@/components/workspace/test-call'
import { changedSections } from '@/lib/agents/config'
import { channelAgent } from '@/lib/agents/channels'
import { listItems } from '@/lib/agents/knowledge'
import { getAgent, listVoices } from '@/lib/agents/queries'
import { pool } from '@/lib/db'
import { workingHours } from '@/lib/db/queries'
import { can } from '@/lib/permissions'
import { listMembers } from '@/lib/team'
import { cn } from '@/lib/utils'
import { requireWorkspace } from '@/lib/workspace'

const tabs = { basics: 'Basics', voice: 'Voice and personality', instructions: 'Instructions and rules', knowledge: 'Knowledge', capabilities: 'Booking and questions', handoff: 'Handoff', channels: 'Channels', test: 'Test', versions: 'Versions' }

export default async function AgentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; use?: string }> }) {
  const { role, id: org, organizations } = await requireWorkspace()
  const found = await getAgent(org, Number((await params).id))
  if (!found) notFound()
  const { agent, versions, live } = found
  const { tab: asked, use: wanted } = await searchParams
  const tab = asked && Object.hasOwn(tabs, asked) ? (asked as keyof typeof tabs) : 'basics'
  const archived = agent.status === 'archived'
  const edit = can(role, 'callers.edit') && !archived
  const shown = { org, agent, edit }
  // Members try what is live. Owners and admins start with the draft when it differs.
  const use = !edit ? 'published' : wanted === 'published' || wanted === 'draft' ? wanted : live && !changedSections(live.config, agent.draft).length ? 'published' : 'draft'

  return (
    <>
      <SameBusiness id={org} />
      <Link href="/app/agents" className="text-sm text-primary hover:underline">
        ← All AI employees
      </Link>
      <AgentHeader copyTo={can(role, 'callers.edit') ? organizations.filter((o) => o.id !== org && can(o.role, 'callers.edit')) : []} org={org} agent={agent} live={live} publishes={can(role, 'agents.publish')} deletes={can(role, 'data.delete')} />
      <nav aria-label="Settings" className="flex gap-2 overflow-x-auto pb-1">
        {Object.entries(tabs).map(([key, label]) => (
          <Link key={key} href={`/app/agents/${agent.id}?tab=${key}`} scroll={false} aria-current={key === tab ? 'page' : undefined} className={cn(buttonVariants({ variant: key === tab ? 'default' : 'outline', size: 'sm' }))}>
            {label}
          </Link>
        ))}
      </nav>
      {tab === 'basics' && <Basics {...shown} />}
      {tab === 'voice' && <VoiceTab {...shown} voices={await listVoices()} />}
      {tab === 'instructions' && <Instructions {...shown} />}
      {tab === 'knowledge' && <KnowledgeTab {...shown} items={await listItems(pool, org)} />}
      {tab === 'capabilities' && <Capabilities {...shown} hours={await workingHours(org)} />}
      {tab === 'handoff' && <Handoff {...shown} team={await listMembers(org)} />}
      {tab === 'channels' && <Channels {...shown} publishes={can(role, 'agents.publish')} chosen={(await channelAgent(pool, org, 'browser')) === agent.id} />}
      {tab === 'versions' && <Versions {...shown} versions={versions} />}
      {tab === 'test' && (
        <Panel
          title="Test by voice"
          action={
            edit && (
              <span className="flex gap-2">
                {(['draft', 'published'] as const).map((choice) => (
                  <Link key={choice} href={`/app/agents/${agent.id}?tab=test&use=${choice}`} scroll={false} className={cn(buttonVariants({ variant: choice === use ? 'default' : 'outline', size: 'sm' }))}>
                    {choice === 'draft' ? 'Draft' : 'Live'}
                  </Link>
                ))}
              </span>
            )
          }
        >
          {archived || (use === 'published' && !live) ? (
            <p className="p-5 text-sm text-muted-foreground">{archived ? 'Restore this employee to test it.' : 'Nothing is published yet, so there is nothing live to test.'}</p>
          ) : (
            <>
              <p className="p-5 text-sm text-muted-foreground">
                {use === 'draft' ? 'Uses your saved draft.' : 'Uses the published version.'} You play the caller. Test calls use your minutes.
              </p>
              <TestCall key={`${agent.id}-${wanted ?? ''}`} callerId={agent.id} use={use} />
            </>
          )}
        </Panel>
      )}
    </>
  )
}
