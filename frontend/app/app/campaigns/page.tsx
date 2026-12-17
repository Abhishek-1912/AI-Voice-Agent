import Link from 'next/link'
import { and, asc, desc, eq, ne } from 'drizzle-orm'
import { connection } from 'next/server'
import { createCampaign, saveNewLeadCalling } from '@/app/actions/campaigns'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, PageHeader, Panel, statusTone } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { TestMode } from '@/components/workspace/test-mode'
import { list, MAX_CONTACTS } from '@/lib/campaigns'
import { instantStatus } from '@/lib/instant-leads'
import { clockTime } from '@/lib/hours'
import { db, pool } from '@/lib/db'
import { aiCallers, leads } from '@/lib/db/schema'
import { settingsFor } from '@/lib/outbound'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

const control = 'h-10 w-full max-w-sm rounded-lg border border-input bg-card px-3 text-sm'

export default async function CampaignsPage() {
  await connection()
  const workspace = await requireWorkspace()
  const [campaigns, agents, people, rules, instant] = await Promise.all([
    list(pool, workspace.id),
    db
      .select({ id: aiCallers.id, name: aiCallers.name })
      .from(aiCallers)
      .where(and(eq(aiCallers.workspaceId, workspace.id), eq(aiCallers.status, 'published')))
      .orderBy(asc(aiCallers.id)),
    db
      .select({ id: leads.id, name: leads.name, consent: leads.consent, stage: leads.stage })
      .from(leads)
      .where(and(eq(leads.workspaceId, workspace.id), ne(leads.stage, 'Do Not Contact')))
      .orderBy(desc(leads.id))
      .limit(MAX_CONTACTS),
    settingsFor(pool, workspace.id),
    instantStatus(pool, workspace.id),
  ])

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader title="Campaigns" description="Work through a list of people under your calling rules." />
      <TestMode />
      <Panel title="Your campaigns">
        {campaigns.length === 0 && <p className="p-5 text-sm text-muted-foreground">No campaigns yet.</p>}
        <ul className="divide-y divide-border">
          {campaigns.map((c) => (
            <li key={c.id} className="flex flex-col gap-1 p-5">
              <p className="flex flex-wrap items-center gap-2">
                <Link href={`/app/campaigns/${c.id}`} className="font-semibold underline-offset-4 hover:underline">
                  {c.name}
                </Link>
                <Badge tone={statusTone(c.status)}>{c.status}</Badge>
              </p>
              <p className="text-sm text-muted-foreground">
                People: {c.total} · Waiting: {c.waiting} · Answered: {c.answered} · Interested: {c.interested} · Skipped: {c.skipped}
              </p>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Call new leads right away (TEST MODE)">
        <p className="px-5 pt-5 text-sm text-muted-foreground">
          When a new lead arrives from your enquiry link, they join the &quot;New leads&quot; campaign and get a test call within seconds. Only people who
          agreed to be called are dialled, and your calling hours, days and holidays still apply. No phone rings yet.
        </p>
        {can(workspace.role, 'campaigns.manage') ? (
          <ActionForm action={saveNewLeadCalling} className="flex flex-col items-start gap-4 p-5">
            <OrgField id={workspace.id} />
            <label className="flex w-full flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">AI employee who calls new leads</span>
              <select name="newLeadAgent" defaultValue={instant?.agentId ?? ''} className={control}>
                <option value="">Off</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" size="lg">
              Save
            </Button>
          </ActionForm>
        ) : (
          <p className="p-5 text-sm text-muted-foreground">{instant ? `On, with ${instant.agentName}.` : 'Off.'} Only an owner or admin can change this.</p>
        )}
      </Panel>
      <Panel title="New campaign">
        {!can(workspace.role, 'campaigns.manage') ? (
          <p className="p-5 text-sm text-muted-foreground">Only an owner or admin can make a campaign.</p>
        ) : agents.length === 0 || people.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">
            You need a published <Link href="/app/agents" className="underline">AI employee</Link> and at least one <Link href="/app/leads" className="underline">lead</Link> first.
          </p>
        ) : (
          <ActionForm action={createCampaign} className="flex flex-col items-start gap-4 p-5">
            <OrgField id={workspace.id} />
            <Field label="Campaign name" name="name" required maxLength={80} autoComplete="off" className="w-full max-w-sm" />
            <label className="flex w-full flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">AI employee</span>
              <select name="agentId" className={control}>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex w-full flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">Tries for each person</span>
              <select name="maxTries" defaultValue="2" className={control}>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
              </select>
            </label>
            <label className="flex w-full flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">Calls at the same time</span>
              <select name="atOnce" defaultValue="1" className={control}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="flex w-full max-w-sm flex-col gap-2">
              <legend className="mb-1.5 text-sm text-muted-foreground">People to call. Only those who gave consent can be dialled.</legend>
              <div className="flex max-h-72 flex-col gap-2 overflow-y-auto rounded-lg border border-border p-3">
                {people.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name={`lead-${p.id}`} defaultChecked={p.consent === 'Verified'} />
                    <span className="min-w-0 truncate">{p.name}</span>
                    {p.consent !== 'Verified' && <span className="text-xs text-muted-foreground">no consent</span>}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="text-sm text-muted-foreground">
              Calls go out only from {clockTime(rules.from)} to {clockTime(rules.to)}, India time, at most {rules.perDay} a day to one number. Change this on the{' '}
              <Link href="/app/do-not-call" className="underline">
                Do Not Call
              </Link>{' '}
              page.
            </p>
            <Button type="submit" size="lg">
              Make campaign
            </Button>
          </ActionForm>
        )}
      </Panel>
    </>
  )
}
