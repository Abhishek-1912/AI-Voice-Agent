import { eq } from 'drizzle-orm'
import { connection } from 'next/server'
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
    </>
  )
}
