import { connection } from 'next/server'
import { Numbers } from '@/components/admin/ui'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { overview, revenueByMonth } from '@/lib/admin'
import { rupees } from '@/lib/money'
import { requireProductOwner } from '@/lib/product-owner'
import { minutes } from '@/lib/usage'

export default async function OverviewPage() {
  await connection()
  await requireProductOwner()
  const totals = await overview()
  const months = await revenueByMonth()

  return (
    <>
      <PageHeader title="Overview" description="Your whole product. Only you can see this." />
      <Numbers
        items={[
          ['Revenue this month', rupees(totals.monthPaise)],
          ['Revenue so far', rupees(totals.totalPaise)],
          ['Businesses', totals.businesses],
          ['New in 30 days', totals.newBusinesses],
          ['Users', totals.users],
          ['AI employees', totals.agents],
          ['Failed calls this month', totals.failed],
          ['Calls this month', totals.calls],
          ['Minutes this month', minutes(totals.seconds)],
          ['Suspended', totals.blocked],
        ]}
      />
      <Panel title="Revenue by month">
        {months.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">No payments recorded yet.</p>}
        <ul className="divide-y divide-border">
          {months.map((m) => (
            <li key={m.month} className="flex justify-between gap-4 px-5 py-3 text-sm">
              <span className="font-mono">{m.month}</span>
              <span className="text-muted-foreground">
                {m.payments} payments · <strong className="text-foreground">{rupees(m.paise)}</strong>
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
