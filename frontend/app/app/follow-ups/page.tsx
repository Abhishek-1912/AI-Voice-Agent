import { connection } from 'next/server'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { TaskList } from '@/components/workspace/task-list'
import { pool } from '@/lib/db'
import { openTasks } from '@/lib/lead-care'
import { requireWorkspace } from '@/lib/workspace'

export default async function FollowUpsPage() {
  await connection()
  const { id: org } = await requireWorkspace()
  const tasks = await openTasks(pool, org)
  return (
    <>
      <SameBusiness id={org} />
      <PageHeader title="Follow-ups" description="Things to do for your leads, the oldest first. Add one from a lead’s page." />
      <Panel title="Waiting">
        <TaskList org={org} tasks={tasks} showLead />
      </Panel>
    </>
  )
}
