import { desc } from 'drizzle-orm'
import { connection } from 'next/server'
import { DeleteButton } from '@/components/workspace/delete-button'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { db } from '@/lib/db'
import { demoRequests } from '@/lib/db/schema'
import { requireProductOwner } from '@/lib/product-owner'

export default async function DemosPage() {
  await connection()
  await requireProductOwner()
  const rows = await db.select().from(demoRequests).orderBy(desc(demoRequests.createdAt)).limit(200)

  return (
    <>
      <PageHeader title="Demo requests" description="People who asked for a demo on the website." />
      <Panel>
        {rows.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">No enquiries yet.</p>}
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 px-5 py-3 text-sm">
              <span className="font-medium">
                {r.name} · {r.business}
              </span>
              <span className="text-muted-foreground">
                {r.phone} · {r.email} · Calls a month: {r.volume || 'not said'}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {r.createdAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
              </span>
              <span className="self-end">
                <DeleteButton url={`/api/demo-requests/${r.id}`} label="Delete" confirmText="Delete this enquiry? This cannot be undone." />
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
