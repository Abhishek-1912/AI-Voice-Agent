import Link from 'next/link'
import { Pager, SearchBar } from '@/components/admin/search'
import { connection } from 'next/server'
import { BusinessStatus } from '@/components/admin/ui'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { businessList } from '@/lib/admin'
import { rupees } from '@/lib/money'
import { requireProductOwner } from '@/lib/product-owner'
import { minutes } from '@/lib/usage'

export default async function BusinessesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  await connection()
  await requireProductOwner()
  const { q = '', status = '', page: asked } = await searchParams
  const page = Math.max(1, Math.floor(Number(asked)) || 1)
  const { rows, total } = await businessList({ q, status }, page)

  return (
    <>
      <PageHeader title="Businesses" description={`${total} found. Open one to change its plan or suspend it.`} />
      <SearchBar q={q} placeholder="Business name or owner email">
        <select name="status" defaultValue={status} aria-label="Status" className="h-10 rounded-lg border border-input bg-card px-3 text-sm">
          <option value="">All</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="deleting">Being deleted</option>
        </select>
      </SearchBar>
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
                  <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">No businesses found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
      <Pager path="/admin/businesses" params={{ q, status }} page={page} total={total} />
    </>
  )
}
