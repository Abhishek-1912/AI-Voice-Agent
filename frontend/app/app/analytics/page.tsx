import { CalendarCheck, CheckCircle2, Clock3, PhoneCall, PhoneForwarded } from 'lucide-react'
import { CallsChart } from '@/components/workspace/calls-chart'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { businessTotals, callAnalysis, callsByDay } from '@/lib/analytics'
import { minutes } from '@/lib/usage'
import { requireWorkspace } from '@/lib/workspace'

export default async function AnalyticsPage() {
  const { id } = await requireWorkspace()
  const [totals, days, analysis] = await Promise.all([businessTotals(id), callsByDay(id), callAnalysis(id)])
  const groups = [
    { title: 'What callers wanted', rows: analysis.intent },
    { title: 'How callers felt', rows: analysis.sentiment },
    { title: 'Results you marked', rows: analysis.result },
  ]
  const cards = [
    { name: 'calls', label: 'Calls', value: String(totals.calls), icon: PhoneCall },
    { name: 'minutes', label: 'Minutes', value: minutes(totals.seconds), icon: Clock3 },
    { name: 'appointments', label: 'Appointments', value: String(totals.appointments), icon: CalendarCheck },
    { name: 'qualified', label: 'Qualified leads', value: String(totals.qualified), icon: CheckCircle2 },
    { name: 'handoffs', label: 'Call-back requests', value: String(totals.handoffs), icon: PhoneForwarded },
  ]
  return (
    <>
      <SameBusiness id={id} />
      <PageHeader title="Analytics" description="Real calls only. Test calls made in the browser are not counted, except in Appointments." />
      <p className="text-sm text-muted-foreground">
        Test calls (TEST MODE), not counted above: <span data-total="tests">{totals.tests}</span>
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5 shadow-sm shadow-ink/5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
              <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-primary">
                <c.icon className="size-4" aria-hidden="true" />
              </span>
            </div>
            <p data-total={c.name} className="font-heading text-3xl font-bold tracking-tight">{c.value}</p>
          </div>
        ))}
      </div>
      <Panel title="Calls in the last 7 days">
        <CallsChart days={days} />
      </Panel>
      <div className="grid gap-4 md:grid-cols-3">
        {groups.map((group) => (
          <Panel key={group.title} title={group.title}>
            {group.rows.length ? (
              <dl className="divide-y divide-border">
                {group.rows.map((row) => (
                  <div key={row.name} className="flex justify-between gap-3 px-5 py-2.5 text-sm">
                    <dt>{row.name}</dt>
                    <dd className="font-mono">{row.calls}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="p-5 text-sm text-muted-foreground">Nothing yet.</p>
            )}
          </Panel>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {analysis.score.average === null
          ? 'No calls have been scored yet.'
          : `AI handling: ${analysis.score.average} out of 100 on average, over ${analysis.score.scored} scored calls. This is the AI’s own guess, not a measurement.`}
      </p>
    </>
  )
}
