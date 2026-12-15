import { connection } from 'next/server'
import { CallExplorer } from '@/components/workspace/call-explorer'
import { PageHeader } from '@/components/workspace/primitives'
import { getCalls } from '@/lib/db/queries'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

export default async function CallsPage() {
  await connection()
  const { role, id: org } = await requireWorkspace()
  const calls = await getCalls()
  return (
    <>
      <SameBusiness id={org} />
      <PageHeader
        title="Calls"
        description="What was said in each call, with a short summary and the details collected."
        actions={
          can(role, 'data.export') && (
            <a href="/api/export/calls" download className="inline-flex h-9 items-center rounded-lg border border-input bg-card px-3 text-sm font-medium hover:bg-muted">
              Download CSV
            </a>
          )
        }
      />
      <CallExplorer org={org} calls={calls} canDelete={can(role, 'data.delete')} />
    </>
  )
}
