import { eq } from 'drizzle-orm'
import { connection } from 'next/server'
import { deleteBusiness } from '@/app/actions/account'
import { saveEmailAlerts } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { BusinessForm } from '@/components/workspace/business-form'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { db } from '@/lib/db'
import { workspaces } from '@/lib/db/schema'
import { timeValue } from '@/lib/hours'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

export default async function BusinessPage() {
  await connection()
  const workspace = await requireWorkspace()
  const [row] = await db.select().from(workspaces).where(eq(workspaces.id, workspace.id))

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader title="Business info" description="Your AI employees answer callers from this. It takes appointments only inside your working hours." />
      <Panel title="About your business">
        {!can(workspace.role, 'business.edit') && <p className="px-5 pt-5 text-sm text-muted-foreground">Only an owner or admin can change this.</p>}
        <fieldset disabled={!can(workspace.role, 'business.edit')}>
          <BusinessForm org={workspace.id} name={row.name} address={row.address} fees={row.fees} info={row.info} opens={timeValue(row.opens)} closes={timeValue(row.closes)} closedDays={row.closedDays} />
        </fieldset>
      </Panel>
      <Panel title="Email alerts">
        <ActionForm action={saveEmailAlerts} className="flex flex-col items-start gap-3 p-5">
          <OrgField id={workspace.id} />
          <fieldset disabled={!can(workspace.role, 'business.edit')} className="flex flex-col items-start gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="emailAlerts" defaultChecked={row.emailAlerts} />
              Email the owners when a call books an appointment or finds a qualified lead
            </label>
            <Button type="submit" size="lg">
              Save
            </Button>
          </fieldset>
        </ActionForm>
      </Panel>
      {can(workspace.role, 'business.delete') && (
        <Panel title="Delete this business">
          <ActionForm action={deleteBusiness} className="flex flex-col gap-3 p-5">
            <OrgField id={workspace.id} />
            <p className="text-sm text-muted-foreground">
              Calls and integrations stop at once. You have 30 days to change your mind on the Account page. After that all contacts, calls, recordings,
              appointments and AI employees are removed for good.
            </p>
            <Field label={`Type ${row.name} to confirm`} name="confirmName" required maxLength={120} autoComplete="off" />
            <Button type="submit" variant="destructive" size="lg">
              Delete this business
            </Button>
          </ActionForm>
        </Panel>
      )}
    </>
  )
}
