import { eq } from 'drizzle-orm'
import { connection } from 'next/server'
import { Bot, CalendarCheck, FileText, GitBranch, PhoneCall, PhoneMissed, UserRoundCheck } from 'lucide-react'
import { saveWorkflows } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { OrgField } from '@/components/workspace/org-field'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { SoonCard } from '@/components/workspace/soon'
import { db } from '@/lib/db'
import { workspaces } from '@/lib/db/schema'
import { can } from '@/lib/permissions'
import { requireWorkspace } from '@/lib/workspace'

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
]

const hours = [
  { value: '', label: 'Off' },
  { value: '1', label: '1 hour before' },
  { value: '2', label: '2 hours before' },
  { value: '24', label: '1 day before' },
]

export default async function WorkflowsPage() {
  await connection()
  const me = await requireWorkspace()
  const [rules] = await db.select().from(workspaces).where(eq(workspaces.id, me.id))
  return (
    <>
      <SameBusiness id={me.id} />
      <PageHeader title="Workflows" description="What happens in a call, from hello to follow-up." />
      <Panel title="Automatic emails">
        <ActionForm action={saveWorkflows} className="flex flex-col items-start gap-4 p-5">
          <OrgField id={me.id} />
          <fieldset disabled={!can(me.role, 'business.edit')} className="flex flex-col items-start gap-4">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Remind the owners about each appointment</span>
              <select name="reminderHours" defaultValue={rules.reminderHours ? String(rules.reminderHours) : ''} className="h-10 rounded-lg border border-input bg-card px-3 text-sm">
                {hours.map((h) => (
                  <option key={h.value} value={h.value}>
                    {h.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="morningSummary" defaultChecked={rules.morningSummary} />
              Email the owners a summary every morning: today&apos;s appointments and yesterday&apos;s calls
            </label>
            <Button type="submit" size="lg">
              Save
            </Button>
          </fieldset>
          <p className="text-xs text-muted-foreground">These emails go to the owners of the business. Messages to your customers need a phone or WhatsApp provider, which is not connected yet.</p>
        </ActionForm>
      </Panel>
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
