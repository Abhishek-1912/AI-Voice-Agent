import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AgentHeader } from '@/components/agents/header'
import { Performance } from '@/components/agents/performance'
import { TestCases } from '@/components/agents/test-cases'
import { TextTest } from '@/components/agents/text-test'
import { Basics, Capabilities, Channels, Handoff, Instructions, KnowledgeTab, Versions, VoiceTab } from '@/components/agents/tabs'
import { buttonVariants } from '@/components/ui/button'
import { Panel } from '@/components/workspace/primitives'
import { Pending } from '@/components/workspace/pending'
import { SameBusiness } from '@/components/workspace/same-business'
import { TestCall } from '@/components/workspace/test-call'
import { changedSections } from '@/lib/agents/config'
import { channelAgent } from '@/lib/agents/channels'
import { listItems } from '@/lib/agents/knowledge'
import { performance } from '@/lib/agents/performance'
import { getAgent, listVoices } from '@/lib/agents/queries'
import { fingerprint, listCases } from '@/lib/agents/test-cases'
import { pool } from '@/lib/db'
import { workingHours } from '@/lib/db/queries'
import { can } from '@/lib/permissions'
import { listMembers } from '@/lib/team'
import { cn } from '@/lib/utils'
import { requireWorkspace } from '@/lib/workspace'

const tabs = { basics: 'Basics', voice: 'Voice and personality', instructions: 'Instructions and rules', knowledge: 'Knowledge', capabilities: 'Booking and questions', handoff: 'Handoff', channels: 'Channels', test: 'Test', versions: 'Versions', performance: 'Performance' }

export default async function AgentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; use?: string; days?: string; tests?: string }> }) {
  const { role, id: org, organizations } = await requireWorkspace()
  const found = await getAgent(org, Number((await params).id))
  if (!found) notFound()
  const { agent, versions, live } = found
  const { tab: asked, use: wanted, days: period, tests } = await searchParams
  const tab = asked && Object.hasOwn(tabs, asked) ? (asked as keyof typeof tabs) : 'basics'
  const archived = agent.status === 'archived'
  const edit = can(role, 'callers.edit') && !archived
  const shown = { org, agent, edit }
  const days = period === '30' ? 30 : 7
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
            <Pending />
          </Link>
        ))}
      </nav>
      {tab === 'basics' && <Basics {...shown} />}
      {tab === 'voice' && <VoiceTab {...shown} voices={await listVoices()} />}
      {tab === 'instructions' && <Instructions {...shown} />}
      {tab === 'knowledge' && <KnowledgeTab {...shown} items={await listItems(pool, org)} />}
      {tab === 'capabilities' && <Capabilities {...shown} hours={await workingHours(org)} />}
      {tab === 'handoff' && <Handoff {...shown} team={await listMembers(org)} />}
      {tab === 'channels' && <Channels {...shown} publishes={can(role, 'agents.publish')} chosen={(await channelAgent(pool, org, 'browser')) === agent.id} answersPhone={(await channelAgent(pool, org, 'phone')) === agent.id} />}
      {tab === 'versions' && <Versions {...shown} versions={versions} />}
      {tab === 'performance' && <Performance id={agent.id} days={days} tests={tests === '1'} data={await performance(org, agent.id, days, tests === '1')} />}
      {tab === 'test' && (
        <>
          {edit && (
            <nav aria-label="Which settings to test" className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Test the</span>
              {(['draft', 'published'] as const).map((choice) => (
                <Link key={choice} href={`/app/agents/${agent.id}?tab=test&use=${choice}`} scroll={false} aria-current={choice === use ? 'true' : undefined} className={cn(buttonVariants({ variant: choice === use ? 'default' : 'outline', size: 'sm' }))}>
                  {choice === 'draft' ? 'Draft' : 'Live'}
                </Link>
              ))}
            </nav>
          )}
          {archived || (use === 'published' && !live) ? (
            <Panel title="Test">
              <p className="p-5 text-sm text-muted-foreground">{archived ? 'Restore this employee to test it.' : 'Nothing is published yet, so there is nothing live to test.'}</p>
            </Panel>
          ) : (
            <>
              <Panel title="Test by typing">
                <p className="px-5 pt-5 text-sm text-muted-foreground">
                  {use === 'draft' ? 'Uses your saved draft.' : 'Uses the published version.'} You play the caller. No call is made and no minutes are used.
                </p>
                <TextTest key={`${agent.id}-${use}`} agentId={agent.id} use={use} />
              </Panel>
              <Panel title="Test by voice">
                <p className="p-5 text-sm text-muted-foreground">
                  {use === 'draft' ? 'Uses your saved draft.' : 'Uses the published version.'} You play the caller. Test calls use your minutes.
                </p>
                <TestCall key={`${agent.id}-${wanted ?? ''}`} callerId={agent.id} use={use} />
              </Panel>
            </>
          )}
          {edit && <TestCases org={org} agentId={agent.id} settings={await fingerprint(org, agent.id)} cases={await listCases(org, agent.id)} />}
        </>
      )}
    </>
  )
}
