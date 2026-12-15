import { connection } from 'next/server'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { recentActivity } from '@/lib/activity'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

const SHOWN = 100
const when = (date: Date) => date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

export default async function ActivityPage() {
  await connection()
  const me = await requireWorkspace()
  const allowed = can(me.role, 'activity.view')
  const rows = allowed ? await recentActivity(me.id, SHOWN) : []

  return (
    <>
      <SameBusiness id={me.id} />
      <PageHeader title="Activity" description="Who changed what in this business." />
      <Panel title={`Last ${SHOWN} changes`}>
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">{allowed ? 'Nothing has been changed yet.' : 'Only an owner or admin can see this.'}</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3 text-sm">
                <span>
                  <span className="font-medium">{row.who ?? 'A deleted account'}</span>
                  <span className="ml-2">{row.action}</span>
                  {row.detail && <span className="ml-2 text-muted-foreground">{row.detail}</span>}
                </span>
                <time dateTime={row.at.toISOString()} className="text-muted-foreground">
                  {when(row.at)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}
