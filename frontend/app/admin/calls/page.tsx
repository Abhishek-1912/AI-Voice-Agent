import Link from 'next/link'
import { connection } from 'next/server'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { callMonitor } from '@/lib/admin'
import { requireProductOwner } from '@/lib/product-owner'

const empty = <p className="p-10 text-center text-sm text-muted-foreground">Nothing in the last 30 days.</p>

export default async function CallMonitorPage() {
  await connection()
  await requireProductOwner()
  const { states, reasons, businesses, recent } = await callMonitor()

  return (
    <>
      <PageHeader title="Calls" description="Every business, last 30 days. No names, numbers or words from calls." />
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="By state">
          {states.length === 0 && empty}
          <ul className="divide-y divide-border">
            {states.map((s) => (
              <li key={`${s.state}-${s.test}`} className="flex justify-between gap-4 px-5 py-3 text-sm">
                <span>{s.state}{s.test && ' (test)'}</span>
                <strong>{s.n}</strong>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Why calls failed">
          {reasons.length === 0 && empty}
          <ul className="divide-y divide-border">
            {reasons.map((r) => (
              <li key={r.reason} className="flex justify-between gap-4 px-5 py-3 text-sm">
                <span>{r.reason}</span>
                <strong>{r.n}</strong>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel title="By business">
        {businesses.length === 0 && empty}
        <ul className="divide-y divide-border">
          {businesses.map((b) => (
            <li key={b.id} className="flex justify-between gap-4 px-5 py-3 text-sm">
              <Link href={`/admin/businesses/${b.id}`} className="text-primary hover:underline">{b.name}</Link>
              <span className="text-muted-foreground">{b.calls} calls · {b.failed} failed</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Latest failed calls">
        {recent.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">No failed calls.</p>}
        <ul className="divide-y divide-border">
          {recent.map((c) => (
            <li key={c.id} className="flex flex-wrap gap-3 px-5 py-3 text-sm">
              <span className="w-28 text-muted-foreground">{c.at}</span>
              <span className="min-w-0 flex-1">{c.business} · {c.reason || 'no reason given'}{c.test && ' · test'}</span>
              <span className="text-muted-foreground">{c.seconds}s</span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
