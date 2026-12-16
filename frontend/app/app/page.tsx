import Link from 'next/link'
import { AlertTriangle, ArrowUpRight, Bot, CheckCircle2, Circle, Clock3, IndianRupee, PhoneCall, Users } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { CallsChart } from '@/components/workspace/calls-chart'
import { callsByDay } from '@/lib/analytics'
import { Badge, PageHeader, Panel, statusTone } from '@/components/workspace/primitives'
import { numberOf } from '@/lib/phone-numbers'
import { formatDuration, formatINR, leadStages } from '@/lib/demo-data'
import { getAiCallers, getCalls, getLeads, hasBusinessInfo } from '@/lib/db/queries'
import { cn } from '@/lib/utils'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

export default async function OverviewPage() {
  const workspace = await requireWorkspace()
  const [all, leads, calls, days, described, phone] = await Promise.all([getAiCallers(), getLeads(), getCalls(), callsByDay(workspace.id), hasBusinessInfo(workspace.id), numberOf(workspace.id)])
  const callers = all.filter((c) => c.status !== 'archived')

  // Test calls are simulations: they are shown, labelled, but never counted as calls.
  const real = calls.filter((c) => !c.isTest)
  const tests = calls.length - real.length
  const seconds = real.reduce((sum, c) => sum + c.durationSec, 0)
  const kpis = [
    { name: 'calls', icon: PhoneCall, label: 'Real calls', value: String(real.length), note: 'Test calls not counted' },
    { name: 'minutes', icon: Clock3, label: 'Call minutes', value: String(Math.ceil(seconds / 60)), note: `Total ${formatDuration(seconds)}` },
    { name: 'leads', icon: Users, label: 'Leads', value: String(leads.length), note: 'In your list' },
    { name: 'agents', icon: Bot, label: 'AI employees', value: String(callers.length), note: 'Saved' },
  ]
  const cost = calls.reduce((sum, c) => sum + c.cost, 0)

  const funnel = leadStages
    .filter((stage) => stage !== 'Do Not Contact' && stage !== 'Lost')
    .map((label) => ({ label, value: leads.filter((l) => l.stage === label).length }))
  const max = Math.max(...funnel.map((f) => f.value), 1)
  const noConsent = leads.filter((l) => l.consent !== 'Verified').length

  const checklist = [
    { label: 'Create your account', done: true },
    { label: 'Add your business info', href: '/app/business', done: described },
    { label: 'Create and publish an AI employee', href: '/app/agents', done: callers.some((c) => c.publishedVersionId) },
    { label: 'Make a test call', href: '/app/agents', done: calls.length > 0 },
    { label: 'Add your first lead', href: '/app/leads', done: leads.length > 0 },
    { label: 'Get a phone number', href: '/app/numbers', done: phone?.status === 'active' },
  ]

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader
        title={`Hello, ${workspace.userName}`}
        description={workspace.name}
        actions={
          <>
            <Link href="/app/leads" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }))}>
              Add lead
            </Link>
            <Link href="/app/agents" className={cn(buttonVariants({ size: 'lg' }))}>
              AI employees
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5 shadow-sm shadow-ink/5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">{k.label}</p>
              <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-primary">
                <k.icon className="size-4" aria-hidden="true" />
              </span>
            </div>
            <p data-total={k.name} className="font-heading text-3xl font-bold tracking-tight">{k.value}</p>
            <p className="text-xs text-muted-foreground">{k.note}</p>
          </div>
        ))}
        <div className="flex flex-col gap-2 rounded-2xl bg-ink p-5 text-ink-foreground">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink-foreground/70">Call cost charged</p>
            <span className="flex size-8 items-center justify-center rounded-lg bg-ink-foreground/10">
              <IndianRupee className="size-4" aria-hidden="true" />
            </span>
          </div>
          <p className="font-heading text-3xl font-bold tracking-tight">{formatINR(cost)}</p>
          <p className="mt-auto text-xs text-signal">Payments are not built yet</p>
        </div>
      </div>

      <Panel
        title="Real calls in the last 7 days"
        action={
          <Link href="/app/analytics" className="flex items-center gap-1 text-xs text-primary hover:underline">
            Analytics <ArrowUpRight className="size-3" aria-hidden="true" />
          </Link>
        }
      >
        <CallsChart days={days} />
        <p className="px-5 pb-4 text-xs text-muted-foreground">
          Test calls (TEST MODE), not counted here: <span data-total="tests">{tests}</span>
        </p>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel title="Leads by stage">
          <ol className="flex flex-col gap-3 p-5">
            {funnel.map((f) => (
              <li key={f.label} className="grid grid-cols-[9rem_1fr_3rem] items-center gap-3 text-sm">
                <span className="text-muted-foreground">{f.label}</span>
                <span className="h-3 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(f.value / max) * 100}%` }} />
                </span>
                <span className="text-right font-mono">{f.value}</span>
              </li>
            ))}
          </ol>
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Alerts">
            {noConsent > 0 ? (
              <p className="flex gap-3 px-5 py-3.5 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                {noConsent} lead(s) without verified consent. They must not be called.
              </p>
            ) : (
              <p className="px-5 py-3.5 text-sm text-muted-foreground">Nothing needs attention.</p>
            )}
          </Panel>
          <Panel
            title="Setup checklist"
            action={
              <span className="font-mono text-xs text-muted-foreground">
                {checklist.filter((c) => c.done).length}/{checklist.length}
              </span>
            }
          >
            <ul className="flex flex-col gap-2.5 p-5">
              {checklist.map((c) => (
                <li key={c.label} className="flex items-center gap-2.5 text-sm">
                  {c.done ? (
                    <CheckCircle2 className="size-4 text-primary" aria-label="Done" />
                  ) : (
                    <Circle className="size-4 text-muted-foreground" aria-label="To do" />
                  )}
                  {c.href && !c.done ? (
                    <Link href={c.href} className="hover:underline">{c.label}</Link>
                  ) : (
                    <span className={c.done ? 'text-muted-foreground line-through' : ''}>{c.label}</span>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel
          title="Recent calls"
          action={
            <Link href="/app/calls" className="flex items-center gap-1 text-xs text-primary hover:underline">
              View all <ArrowUpRight className="size-3" aria-hidden="true" />
            </Link>
          }
        >
          {calls.length === 0 && <p className="p-5 text-sm text-muted-foreground">No calls yet.</p>}
          <ul className="divide-y divide-border">
            {calls.slice(0, 5).map((c) => (
              <li key={c.id} className="flex items-center gap-4 px-5 py-3 text-sm">
                <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{c.startedAt.split(', ')[1]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.contact}</span>
                  {c.isTest && <span className="block text-xs font-semibold text-primary">TEST MODE</span>}
                  <span className="block truncate text-xs text-muted-foreground">{c.outcome}</span>
                </span>
                <span className="hidden font-mono text-xs text-muted-foreground sm:block">{formatDuration(c.durationSec)}</span>
                <Badge tone={statusTone(c.status)}>{c.status}</Badge>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="AI employees">
          {callers.length === 0 && <p className="p-5 text-sm text-muted-foreground">None yet.</p>}
          <ul className="divide-y divide-border">
            {callers.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-5 py-3.5 text-sm">
                <span className="truncate font-medium">{c.name}</span>
                <Badge>{c.language}</Badge>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  )
}
