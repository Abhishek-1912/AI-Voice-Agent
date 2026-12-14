import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'
import { Bot, CalendarCheck, FileText, GitBranch, PhoneCall, PhoneMissed, Repeat, UserRoundCheck } from 'lucide-react'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SoonCard } from '@/components/workspace/soon'

const flow = [
  { icon: PhoneCall, title: 'A call starts', body: 'In your browser today' },
  { icon: Bot, title: 'AI employee talks', body: 'Answers and asks your questions' },
  { icon: FileText, title: 'Details saved', body: 'Recording, transcript, summary' },
  { icon: CalendarCheck, title: 'Appointment noted', body: 'When the caller asks for one' },
  { icon: UserRoundCheck, title: 'Your team follows up', body: 'Confirms or calls back' },
]

const planned = [
  { icon: GitBranch, title: 'Your own steps', body: 'Choose what happens after each kind of call.' },
  { icon: PhoneMissed, title: 'Missed call follow-up', body: 'Call back a person who could not be reached.' },
  { icon: Repeat, title: 'Reminders', body: 'Remind people before an appointment.' },
]

export default async function WorkflowsPage() {
  const { id } = await requireWorkspace()
  return (
    <>
      <SameBusiness id={id} />
      <PageHeader title="Workflows" description="What happens in a call, from hello to follow-up." />
      <Panel title="How every call works today">
        <ol className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-5">
          {flow.map((step, i) => (
            <li key={step.title} className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
              <div className="flex items-center justify-between">
                <span className="flex size-9 items-center justify-center rounded-lg bg-accent text-primary">
                  <step.icon className="size-4" aria-hidden="true" />
                </span>
                <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
              </div>
              <h3 className="text-sm font-bold">{step.title}</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </Panel>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {planned.map((p) => (
          <SoonCard key={p.title} {...p} />
        ))}
      </div>
    </>
  )
}
