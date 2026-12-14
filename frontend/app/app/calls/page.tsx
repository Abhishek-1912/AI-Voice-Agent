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
      <PageHeader title="Calls" description="What was said in each call, with a short summary and the details collected." />
      <CallExplorer org={org} calls={calls} canDelete={can(role, 'data.delete')} />
    </>
  )
}
