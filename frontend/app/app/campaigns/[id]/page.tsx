import Link from 'next/link'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { campaignAction } from '@/app/actions/campaigns'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { AutoRefresh } from '@/components/workspace/auto-refresh'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, PageHeader, Panel, statusTone } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { TestMode } from '@/components/workspace/test-mode'
import { problemWith } from '@/lib/calling-rules'
import { detail } from '@/lib/campaigns'
import { pool } from '@/lib/db'
import { settingsFor } from '@/lib/outbound'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const workspace = await requireWorkspace()
  const id = Number((await params).id)
  const campaign = Number.isInteger(id) && id > 0 ? await detail(pool, workspace.id, id) : null
  if (!campaign) notFound()
  const closed = problemWith(await settingsFor(pool, workspace.id), new Date(), { today: 0, week: 0 })
  const buttons = [
    ['start', campaign.status === 'Paused' ? 'Resume' : 'Start', ['Draft', 'Paused']],
    ['pause', 'Pause', ['Running']],
    ['stop', 'Stop for good', ['Draft', 'Running', 'Paused']],
  ] as const

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader title={campaign.name} description={`AI employee: ${campaign.agent ?? 'removed'} · up to ${campaign.maxTries} tries each · ${campaign.atOnce} at a time`} />
      <TestMode />
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={statusTone(campaign.status)}>{campaign.status}</Badge>
        {can(workspace.role, 'campaigns.manage') &&
          buttons
            .filter(([, , when]) => (when as readonly string[]).includes(campaign.status))
            .map(([what, label]) => (
              <ActionForm key={what} action={campaignAction} className="flex items-center gap-2">
                <OrgField id={workspace.id} />
                <input type="hidden" name="campaignId" value={campaign.id} />
                <input type="hidden" name="do" value={what} />
                <Button type="submit" variant={what === 'start' ? 'default' : 'outline'}>
                  {label}
                </Button>
              </ActionForm>
            ))}
        <Link href="/app/campaigns" className="text-sm underline">
          All campaigns
        </Link>
      </div>
      {campaign.status === 'Running' && (
        <>
          <AutoRefresh seconds={5} />
          <p role="status" className="text-sm text-muted-foreground">
            {closed ? `Waiting. ${closed}` : 'Working through the list, one person every few seconds.'}
          </p>
        </>
      )}
      <Panel title={`People: ${campaign.total} · Waiting: ${campaign.waiting} · Answered: ${campaign.answered} · Not reached: ${campaign.missed} · Skipped: ${campaign.skipped}`}>
        <ul className="divide-y divide-border">
          {campaign.contacts.map((c) => (
            <li key={c.leadId} className="flex flex-col gap-1 px-5 py-3 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <Link href={`/app/leads/${c.leadId}`} className="font-medium underline-offset-4 hover:underline">
                  {c.name}
                </Link>
                {c.note && <p className="text-sm text-muted-foreground">{c.note}</p>}
              </div>
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                Tries: {c.tries}
                <Badge tone={c.status === 'Answered' ? 'primary' : c.status === 'Skipped' ? 'danger' : 'muted'}>{c.result ? `${c.status}: ${c.result} (test)` : c.status}</Badge>
              </p>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
