import { CalendarCheck, CheckCircle2, Clock3, Moon, PhoneCall, PhoneForwarded, Repeat2 } from 'lucide-react'
import { CallsChart } from '@/components/workspace/calls-chart'
import { HoursChart } from '@/components/workspace/hours-chart'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { businessTotals, callAnalysis, callPatterns, callsByDay, PATTERN_DAYS } from '@/lib/analytics'
import { clockTime } from '@/lib/hours'
import { minutes } from '@/lib/usage'
import { requireWorkspace } from '@/lib/workspace'

export default async function AnalyticsPage() {
  const { id } = await requireWorkspace()
  const [totals, days, analysis, patterns] = await Promise.all([businessTotals(id), callsByDay(id), callAnalysis(id), callPatterns(id)])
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
      <Panel title={`When people call, last ${PATTERN_DAYS} days`}>
        <div className="grid gap-4 p-5 sm:grid-cols-3">
          <div>
            <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Moon className="size-4" aria-hidden="true" /> Calls while you were closed
            </p>
            <p data-total="after-hours" className="font-heading text-3xl font-bold tracking-tight">{patterns.afterHours}</p>
            <p className="text-xs text-muted-foreground">
              of {patterns.total} calls that came in. Open {clockTime(patterns.opens)} to {clockTime(patterns.closes)}; change it in Business.
            </p>
          </div>
          <div>
            <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Clock3 className="size-4" aria-hidden="true" /> Busiest hour
            </p>
            <p data-total="busiest" className="font-heading text-3xl font-bold tracking-tight">
              {patterns.busiest ? clockTime(patterns.busiest.hour * 60) : 'No calls yet'}
            </p>
            {patterns.busiest && <p className="text-xs text-muted-foreground">{patterns.busiest.calls} calls in that hour of the day.</p>}
          </div>
          <div>
            <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Repeat2 className="size-4" aria-hidden="true" /> People who called again
            </p>
            {patterns.repeat.length ? (
              <ul data-total="repeat" className="mt-1 divide-y divide-border text-sm">
                {patterns.repeat.map((r) => (
                  <li key={r.phone} className="flex justify-between gap-3 py-1.5">
                    <span className="truncate">{r.contact || r.phone}</span>
                    <span className="font-mono">{r.calls} calls</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Nobody yet.</p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">Someone who keeps calling may need a person to call back.</p>
          </div>
        </div>
        <HoursChart byHour={patterns.byHour} opens={patterns.opens} closes={patterns.closes} />
        <p className="px-5 pb-4 text-xs text-muted-foreground">Calls that came in, by hour of the day in India. Grey bars are hours you are closed. Test calls and calls you made are not counted.</p>
      </Panel>
      <p className="text-sm text-muted-foreground">
        {analysis.score.average === null
          ? 'No calls have been scored yet.'
          : `AI handling: ${analysis.score.average} out of 100 on average, over ${analysis.score.scored} scored calls. This is the AI’s own guess, not a measurement.`}
      </p>
    </>
  )
}
