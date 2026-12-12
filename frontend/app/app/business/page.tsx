import { eq } from 'drizzle-orm'
import { connection } from 'next/server'
import { BusinessForm } from '@/components/workspace/business-form'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { db } from '@/lib/db'
import { workspaces } from '@/lib/db/schema'
import { timeValue } from '@/lib/hours'
import { requireWorkspace } from '@/lib/workspace'

export default async function BusinessPage() {
  await connection()
  const workspace = await requireWorkspace()
  const [row] = await db.select().from(workspaces).where(eq(workspaces.id, workspace.id))

  return (
    <>
      <PageHeader title="Business info" description="Your AI caller answers callers from this. It takes appointments only inside your working hours." />
      <Panel title="About your business">
        <BusinessForm address={row.address} fees={row.fees} info={row.info} opens={timeValue(row.opens)} closes={timeValue(row.closes)} closedDays={row.closedDays} />
      </Panel>
    </>
  )
}
