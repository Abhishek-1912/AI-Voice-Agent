import { connection } from 'next/server'
import { addBusiness } from '@/app/actions/businesses'
import { switchOrganization } from '@/app/actions/team'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { overview } from '@/lib/businesses'
import { pool } from '@/lib/db'
import { rupees } from '@/lib/money'
import { requireWorkspace } from '@/lib/workspace'

export default async function BusinessesPage() {
  await connection()
  const { userId, id: current } = await requireWorkspace()
  const rows = await overview(pool, userId)

  return (
    <>
      <SameBusiness id={current} />
      <PageHeader title="All businesses" description="For agencies and people with more than one business. Each keeps its own contacts, calls, team and balance." />
      <Panel title="Businesses you run">
        {rows.length === 0 && <p className="p-5 text-sm text-muted-foreground">You do not own or manage a business yet.</p>}
        <ul className="divide-y divide-border">
          {rows.map((b) => (
            <li key={b.id} className="flex flex-col gap-3 p-5 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="truncate">{b.name}</span>
                  {b.id === current && <Badge tone="primary">Open now</Badge>}
                  {b.paused && <Badge tone="danger">Paused</Badge>}
                </p>
                <p className="text-sm text-muted-foreground">
                  Calls in 30 days: {b.calls} · Leads: {b.leads} · Coming appointments: {b.appointments} · Balance: {rupees(b.balancePaise)}
                </p>
              </div>
              <form action={switchOrganization}>
                <input type="hidden" name="workspaceId" value={b.id} />
                <Button type="submit" variant="outline">
                  Open<span className="sr-only"> {b.name}</span>
                </Button>
              </form>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Add a business">
        <ActionForm action={addBusiness} className="flex flex-col items-start gap-3 p-5">
          <OrgField id={current} />
          <Field label="Business name" name="businessName" required maxLength={120} autoComplete="organization" className="w-full max-w-sm" />
          <p className="text-sm text-muted-foreground">A new business starts with no balance and no contacts. The free joining credit is given only once.</p>
          <Button type="submit" size="lg">
            Add business
          </Button>
        </ActionForm>
      </Panel>
    </>
  )
}
