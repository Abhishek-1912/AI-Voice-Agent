import { connection } from 'next/server'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { auditList } from '@/lib/platform-audit'
import { requireProductOwner } from '@/lib/product-owner'

export default async function AuditPage() {
  await connection()
  await requireProductOwner()
  const rows = await auditList()
  return (
    <>
      <PageHeader title="Audit log" description="Every change made from this dashboard. It cannot be edited or erased." />
      <Panel>
        {rows.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">Nothing recorded yet.</p>}
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 px-5 py-3 text-sm">
              <p>
                <span className="font-medium">{r.action}</span>
                {r.workspaceId !== null && <span className="text-muted-foreground"> · {r.business ?? `business ${r.workspaceId}`}</span>}
              </p>
              <p>{r.reason}</p>
              <p className="text-xs text-muted-foreground">
                {r.at} · {r.who}
                {r.before ? ` · was ${JSON.stringify(r.before)}` : ''}
                {r.after ? ` · now ${JSON.stringify(r.after)}` : ''}
              </p>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
