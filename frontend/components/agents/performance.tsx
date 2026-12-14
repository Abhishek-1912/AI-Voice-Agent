import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { Panel } from '@/components/workspace/primitives'
import type { performance, Totals } from '@/lib/agents/performance'
import { cn } from '@/lib/utils'

const length = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

const shown = (t: Totals): [string, string, string][] => [
  ['calls', 'Calls', String(t.calls)],
  ['connected', 'Connected', String(t.connected)],
  ['minutes', 'Minutes', String(Math.ceil(t.seconds / 60))],
  ['average', 'Average length', t.connected ? length(Math.round(t.seconds / t.connected)) : '—'],
  ['bookings', 'Bookings', String(t.bookings)],
  ['qualified', 'Qualified leads', String(t.qualified)],
  ['handoffs', 'Handoffs', String(t.handoffs)],
  ['failed', 'Failed', String(t.failed)],
  ['reply', 'Reply time', t.reply === null ? '—' : `${t.reply.toFixed(1)} s`],
]

const columns = ['calls', 'connected', 'bookings', 'qualified', 'handoffs', 'failed']

export function Performance({ id, days, tests, data }: { id: number; days: number; tests: boolean; data: Awaited<ReturnType<typeof performance>> }) {
  const link = (next: { days: number; tests: boolean }, label: string, current: boolean) => (
    <Link
      href={`/app/agents/${id}?tab=performance&days=${next.days}${next.tests ? '&tests=1' : ''}`}
      scroll={false}
      aria-current={current ? 'true' : undefined}
      className={cn(buttonVariants({ variant: current ? 'default' : 'outline', size: 'sm' }))}
    >
      {label}
    </Link>
  )
  return (
    <Panel title="Performance">
      <div className="flex flex-wrap items-center gap-2 p-5 pb-0">
        {link({ days: 7, tests }, '7 days', days === 7)}
        {link({ days: 30, tests }, '30 days', days === 30)}
        {link({ days, tests: !tests }, 'Include test calls', tests)}
      </div>
      {!data.total.calls ? (
        <p className="p-5 text-sm text-muted-foreground">
          {`Not enough data: no calls in the last ${days} days.`}
          {!tests && ' Test calls are left out.'}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-3">
            {shown(data.total).map(([key, label, value]) => (
              <div key={key}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd data-total={key} className="text-xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">By version</caption>
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-2 font-normal">Version</th>
                  {shown(data.total).filter(([key]) => columns.includes(key)).map(([key, label]) => (
                    <th key={key} className="px-3 py-2 font-normal">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.byVersion.map((row) => (
                  <tr key={row.version}>
                    <th scope="row" className="px-5 py-2 font-medium">{row.version || '—'}</th>
                    {shown(row).filter(([key]) => columns.includes(key)).map(([key, , value]) => (
                      <td key={key} className="px-3 py-2">{value}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  )
}
