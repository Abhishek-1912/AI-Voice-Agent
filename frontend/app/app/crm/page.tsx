import { connection as connectionOf } from 'next/server'
import { crmAction } from '@/app/actions/crm'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { TestMode } from '@/components/workspace/test-mode'
import { connection, logOf, ours, providers, standardMap, waiting, type Provider } from '@/lib/crm'
import { pool } from '@/lib/db'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

const control = 'h-10 w-full max-w-xs rounded-lg border border-input bg-card px-3 text-sm'
const labels = { name: 'Name', phone: 'Phone', interest: 'Interest', budget: 'Budget', stage: 'Stage', source: 'Source' } as const
const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

export default async function CrmPage() {
  await connectionOf()
  const workspace = await requireWorkspace()
  const link = await connection(pool, workspace.id)
  const [log, pending] = await Promise.all([logOf(pool, workspace.id), link ? waiting(pool, workspace.id, link.provider) : 0])
  const manage = can(workspace.role, 'crm.manage')
  const shown = link?.map ?? standardMap('zoho')

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader title="CRM" description="Link your leads to Zoho CRM or HubSpot." />
      <TestMode what="No CRM is signed in to yet, so nothing is sent. Each lead is only written out the way your CRM would receive it, in the log below." />
      <Panel title={link ? `Linked to ${providers[link.provider]}` : 'Link a CRM'}>
        {!manage ? (
          <p className="p-5 text-sm text-muted-foreground">Only an owner or admin can change the CRM link.</p>
        ) : (
          <ActionForm action={crmAction} className="flex flex-col items-start gap-4 p-5">
            <OrgField id={workspace.id} />
            <input type="hidden" name="do" value="connect" />
            <label className="flex w-full flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">CRM</span>
              <select name="provider" defaultValue={link?.provider ?? 'zoho'} className={control}>
                {(Object.keys(providers) as Provider[]).map((p) => (
                  <option key={p} value={p}>
                    {providers[p]}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="grid w-full gap-3 sm:grid-cols-2">
              <legend className="mb-1.5 text-sm text-muted-foreground">Field names in your CRM. Leave a box empty for the standard name, or type - to skip a field.</legend>
              {ours.map((key) => (
                <label key={key} className="flex flex-col gap-1.5 text-sm">
                  <span className="text-muted-foreground">{labels[key]}</span>
                  <input name={`field-${key}`} defaultValue={link ? shown[key] : ''} placeholder={standardMap(link?.provider ?? 'zoho')[key] || 'not sent'} maxLength={60} className={control} />
                </label>
              ))}
            </fieldset>
            <Button type="submit" size="lg">
              {link ? 'Save' : 'Link CRM'}
            </Button>
          </ActionForm>
        )}
        {link && manage && (
          <div className="flex flex-wrap items-center gap-3 border-t border-border p-5">
            <ActionForm action={crmAction} className="flex items-center gap-3">
              <OrgField id={workspace.id} />
              <input type="hidden" name="do" value="sync" />
              <Button type="submit">Write {pending} new lead{pending === 1 ? '' : 's'} as tests</Button>
            </ActionForm>
            <ActionForm action={crmAction}>
              <OrgField id={workspace.id} />
              <input type="hidden" name="do" value="disconnect" />
              <Button type="submit" variant="outline">
                Disconnect
              </Button>
            </ActionForm>
          </div>
        )}
      </Panel>
      <Panel title="What would be sent">
        {log.length === 0 && <p className="p-5 text-sm text-muted-foreground">Nothing yet.</p>}
        <ul className="divide-y divide-border">
          {log.map((row) => (
            <li key={row.id} className="flex flex-col gap-1 p-5 text-sm">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {row.name}
                <Badge>{row.status === 'Test' ? 'Test, not sent' : row.status}</Badge>
                <span className="text-xs font-normal text-muted-foreground">
                  {providers[row.provider]} · {when.format(row.at)}
                </span>
              </p>
              <code className="break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs">{JSON.stringify(row.payload)}</code>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
