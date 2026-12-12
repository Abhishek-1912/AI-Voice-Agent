import { eq } from 'drizzle-orm'
import { connection } from 'next/server'
import { deleteBusiness } from '@/app/actions/account'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { BusinessForm } from '@/components/workspace/business-form'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { db } from '@/lib/db'
import { workspaces } from '@/lib/db/schema'
import { timeValue } from '@/lib/hours'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

export default async function BusinessPage() {
  await connection()
  const workspace = await requireWorkspace()
  const [row] = await db.select().from(workspaces).where(eq(workspaces.id, workspace.id))

  return (
    <>
      <PageHeader title="Business info" description="Your AI caller answers callers from this. It takes appointments only inside your working hours." />
      <Panel title="About your business">
        {!can(workspace.role, 'business.edit') && <p className="px-5 pt-5 text-sm text-muted-foreground">Only an owner or admin can change this.</p>}
        <fieldset disabled={!can(workspace.role, 'business.edit')}>
          <BusinessForm name={row.name} address={row.address} fees={row.fees} info={row.info} opens={timeValue(row.opens)} closes={timeValue(row.closes)} closedDays={row.closedDays} />
        </fieldset>
      </Panel>
      {can(workspace.role, 'business.delete') && (
        <Panel title="Delete this business">
          <ActionForm action={deleteBusiness} className="flex flex-col gap-3 p-5">
            <p className="text-sm text-muted-foreground">
              Calls and integrations stop at once. You have 30 days to change your mind on the Account page. After that all contacts, calls, recordings,
              appointments and AI callers are removed for good.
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
