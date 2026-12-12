import { connection } from 'next/server'
import { CallExplorer } from '@/components/workspace/call-explorer'
import { PageHeader } from '@/components/workspace/primitives'
import { getCalls } from '@/lib/db/queries'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

export default async function CallsPage() {
  await connection()
  const { role } = await requireWorkspace()
  const calls = await getCalls()
  return (
    <>
      <PageHeader title="Calls" description="What was said in each call, with a short summary and the details collected." />
      <CallExplorer calls={calls} canDelete={can(role, 'data.delete')} />
    </>
  )
}
