import Link from 'next/link'
import { connection } from 'next/server'
import { BusinessStatus } from '@/components/admin/ui'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { allBusinesses } from '@/lib/admin'
import { rupees } from '@/lib/money'
import { requireProductOwner } from '@/lib/product-owner'
import { minutes } from '@/lib/usage'

export default async function BusinessesPage() {
  await connection()
  await requireProductOwner()
  const rows = await allBusinesses()

  return (
    <>
      <PageHeader title="Businesses" description="Open one to change its plan or block it." />
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                {['Business', 'Owner', 'Plan', 'Minutes this month', 'Calls this month', 'Paid so far', 'Joined', 'Status'].map((h) => (
                  <th key={h} className="px-4 py-2.5 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((b) => (
                <tr key={b.id} className="hover:bg-muted/50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/businesses/${b.id}`} className="font-medium text-primary hover:underline">{b.name}</Link>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{b.email ?? '—'}</td>
                  <td className="px-4 py-3 capitalize">{b.plan}</td>
                  <td className="px-4 py-3 font-mono text-xs">{minutes(b.seconds)}</td>
                  <td className="px-4 py-3 font-mono text-xs">{b.calls}</td>
                  <td className="px-4 py-3 font-mono text-xs">{rupees(b.paise)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{b.joined}</td>
                  <td className="px-4 py-3"><BusinessStatus blocked={b.blocked} deleting={b.deleting} /></td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">No businesses yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  )
}
