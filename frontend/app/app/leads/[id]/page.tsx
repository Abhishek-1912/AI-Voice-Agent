import Link from 'next/link'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { leadCare } from '@/app/actions/lead-care'
import { TextArea } from '@/components/agents/text-area'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { PageHeader, Panel } from '@/components/workspace/primitives'
import { SameBusiness } from '@/components/workspace/same-business'
import { TaskList } from '@/components/workspace/task-list'
import { pool } from '@/lib/db'
import { openTasks, timeline } from '@/lib/lead-care'
import { requireWorkspace } from '@/lib/workspace'

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const { id: org } = await requireWorkspace()
  const leadId = Number((await params).id)
  if (!Number.isInteger(leadId) || leadId <= 0) notFound()
  const { rows } = await pool.query<{ name: string; phone: string; interest: string | null; budget: string | null; owner: string; stage: string }>(
    'select name, phone, interest, budget, owner, stage from leads where id = $1 and workspace_id = $2',
    [leadId, org],
  )
  const lead = rows[0]
  if (!lead) notFound()
  const [events, tasks] = await Promise.all([timeline(pool, org, leadId), openTasks(pool, org)])

  const hidden = (what: string) => (
    <>
      <input type="hidden" name="do" value={what} />
      <input type="hidden" name="leadId" value={leadId} />
      <OrgField id={org} />
    </>
  )

  return (
    <>
      <SameBusiness id={org} />
      <PageHeader
        title={lead.name}
        description={`${lead.phone} · ${lead.stage}`}
        actions={
          <span className="flex gap-4 text-sm">
            <Link href={`/app/leads/${leadId}/call`} className="text-primary hover:underline">
              Call
            </Link>
            <Link href={`/app/leads/${leadId}/consent`} className="text-primary hover:underline">
              Consent
            </Link>
            <Link href="/app/leads" className="text-primary hover:underline">
              Back to leads
            </Link>
          </span>
        }
      />
      <Panel title="Details">
        {/* Keyed by what is saved, so the boxes show the stored spelling after a change. */}
        <ActionForm key={JSON.stringify(lead)} action={leadCare} className="grid gap-4 p-5 sm:grid-cols-2">
          {hidden('edit')}
          <Field label="Name" name="name" required maxLength={120} defaultValue={lead.name} />
          <Field label="Phone (a new number needs consent again)" name="phone" required maxLength={24} defaultValue={lead.phone} />
          <Field label="Interest" name="interest" maxLength={120} defaultValue={lead.interest ?? ''} />
          <Field label="Budget" name="budget" maxLength={60} defaultValue={lead.budget ?? ''} />
          <Field label="Owner" name="owner" maxLength={80} defaultValue={lead.owner} />
          <div className="self-end">
            <Button type="submit" size="lg">
              Save details
            </Button>
          </div>
        </ActionForm>
      </Panel>
      <Panel title="Follow-ups">
        <TaskList org={org} tasks={tasks.filter((task) => task.leadId === leadId)} />
        <ActionForm action={leadCare} clearWhenSaved className="grid gap-4 border-t border-border p-5 sm:grid-cols-[1fr_12rem_auto]">
          {hidden('task')}
          <Field label="What to do" name="title" required maxLength={200} />
          <Field label="By when" name="dueOn" type="date" required />
          <div className="self-end">
            <Button type="submit" size="lg">
              Add follow-up
            </Button>
          </div>
        </ActionForm>
      </Panel>
      <Panel title="History">
        <ActionForm action={leadCare} clearWhenSaved className="grid gap-4 p-5">
          {hidden('note')}
          <TextArea label="Note" name="note" rows={3} maxLength={1000} required />
          <div>
            <Button type="submit">Add note</Button>
          </div>
        </ActionForm>
        <ul className="divide-y divide-border border-t border-border">
          {events.map((event) => (
            <li key={event.id} className="flex flex-col gap-1 p-5 text-sm">
              <span className="whitespace-pre-wrap break-words">{event.text}</span>
              <span className="text-xs text-muted-foreground">
                {when.format(event.at)}
                {event.who ? ` · ${event.who}` : ''}
              </span>
            </li>
          ))}
          {!events.length && <li className="p-5 text-sm text-muted-foreground">No history yet.</li>}
        </ul>
      </Panel>
    </>
  )
}
