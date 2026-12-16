import { CalendarCheck, CheckCircle2, Clock3, PhoneCall, PhoneForwarded } from 'lucide-react'
import { CallsChart } from '@/components/workspace/calls-chart'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { businessTotals, callsByDay } from '@/lib/analytics'
import { minutes } from '@/lib/usage'
import { requireWorkspace } from '@/lib/workspace'

export default async function AnalyticsPage() {
  const { id } = await requireWorkspace()
  const [totals, days] = await Promise.all([businessTotals(id), callsByDay(id)])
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
    </>
  )
}
