import Link from 'next/link'
import { leadCare } from '@/app/actions/lead-care'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { OrgField } from '@/components/workspace/org-field'
import { Badge } from '@/components/workspace/primitives'

type Task = { id: string; leadId: number; leadName: string; title: string; dueOn: string }

const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', dateStyle: 'medium' })

export function TaskList({ org, tasks, showLead }: { org: number; tasks: Task[]; showLead?: boolean }) {
  const today = todayInIndia()
  if (!tasks.length) return <p className="p-5 text-sm text-muted-foreground">No follow-ups waiting.</p>
  return (
    <ul className="divide-y divide-border">
      {tasks.map((task) => (
        <li key={task.id} className="flex flex-wrap items-center gap-3 p-5 text-sm">
          <span className="min-w-0 flex-1">
            <span className="block font-medium break-words">{task.title}</span>
            <span className="text-xs text-muted-foreground">
              {showLead && (
                <Link href={`/app/leads/${task.leadId}`} className="text-primary hover:underline">
                  {task.leadName}
                </Link>
              )}
              {showLead && ' · '}
              {day.format(new Date(`${task.dueOn}T00:00:00Z`))}
            </span>
          </span>
          {task.dueOn < today && <Badge tone="muted">Overdue</Badge>}
          {task.dueOn === today && <Badge tone="primary">Today</Badge>}
          <ActionForm action={leadCare} className="flex items-center gap-2">
            <input type="hidden" name="do" value="done" />
            <input type="hidden" name="taskId" value={task.id} />
            <OrgField id={org} />
            <Button type="submit" size="sm" variant="outline">
              Done
            </Button>
          </ActionForm>
        </li>
      ))}
    </ul>
  )
}
