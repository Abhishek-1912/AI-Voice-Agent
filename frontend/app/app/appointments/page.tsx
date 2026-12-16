import { suppressedNumbers } from '@/lib/suppression'
import { pool } from '@/lib/db'
import { and, asc, eq, gte, ne, sql } from 'drizzle-orm'
import { connection } from 'next/server'
import { setAppointmentStatus } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { AppointmentForm } from '@/components/workspace/appointment-form'
import { CalendarLink } from '@/components/workspace/calendar-link'
import { can } from '@/lib/permissions'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { AddToCalendar, ContactButtons } from '@/components/workspace/contact-buttons'
import { calendarLink, internationalNumber } from '@/lib/contact-links'
import { db } from '@/lib/db'
import { appointments, leads, workspaces } from '@/lib/db/schema'
import { clockTime, closedDayNames } from '@/lib/hours'
import { requireWorkspace } from '@/lib/workspace'
import { SameBusiness } from '@/components/workspace/same-business'

const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export default async function AppointmentsPage() {
  await connection()
  const workspace = await requireWorkspace()
  const [hours] = await db.select().from(workspaces).where(eq(workspaces.id, workspace.id))
  const list = await db
    .select()
    .from(appointments)
    .where(
      and(
        eq(appointments.workspaceId, workspace.id),
        ne(appointments.status, 'Cancelled'),
        gte(appointments.startsAt, sql`now() - interval '1 day'`),
      ),
    )
    .orderBy(asc(appointments.startsAt))
    .limit(200)
  // Someone in Leads who has not agreed, or asked to be left alone, gets no contact buttons here either.
  const people = await db
    .select({ phone: leads.phone, consent: leads.consent, stage: leads.stage })
    .from(leads)
    .where(eq(leads.workspaceId, workspace.id))
  const blocked = new Set(people.filter((p) => p.consent === 'Revoked' || p.stage === 'Do Not Contact').map((p) => internationalNumber(p.phone)))
  for (const number of await suppressedNumbers(pool, workspace.id)) blocked.add(number)

  return (
    <>
      <SameBusiness id={workspace.id} />
      <PageHeader
        title="Appointments"
        description={`Times your AI employees took. They will not offer a time that is listed here. Slots are 30 minutes, ${clockTime(hours.opens)} to ${clockTime(hours.closes)}.${hours.closedDays ? ` Closed: ${closedDayNames(hours.closedDays).join(', ')}.` : ''}`}
      />
      <Panel title="Add an appointment">
        <AppointmentForm org={workspace.id} />
      </Panel>
      <Panel title="Upcoming">
        {list.length === 0 && <p className="p-5 text-sm text-muted-foreground">No appointments yet.</p>}
        <ul className="divide-y divide-border">
          {list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <strong className="w-48 font-medium">{when.format(a.startsAt)}</strong>
              <span className="flex-1">
                {a.name} <span className="text-muted-foreground">{a.phone}</span>
              </span>
              <Badge>{a.status}</Badge>
              {blocked.has(internationalNumber(a.phone)) && internationalNumber(a.phone) ? (
                <span className="text-xs text-muted-foreground">Do not contact</span>
              ) : (
                <ContactButtons
                  name={a.name}
                  phone={a.phone}
                  message={
                    a.status === 'Confirmed'
                      ? `Hello ${a.name}, this is ${hours.name}. Your appointment on ${when.format(a.startsAt)} is confirmed.`
                      : `Hello ${a.name}, this is ${hours.name}. Your appointment request for ${when.format(a.startsAt)} is noted. Please reply to confirm.`
                  }
                />
              )}
              <AddToCalendar name={a.name} href={calendarLink({ name: a.name, business: hours.name, startsAt: a.startsAt })} />
              {a.status === 'Requested' && (
                <ActionForm action={setAppointmentStatus} className="flex items-center gap-2">
                  <OrgField id={workspace.id} />
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="status" value="Confirmed" />
                  <Button type="submit" variant="outline" size="sm">Confirm</Button>
                </ActionForm>
              )}
              <ActionForm action={setAppointmentStatus} className="flex items-center gap-2">
                <OrgField id={workspace.id} />
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="status" value="Cancelled" />
                <Button type="submit" variant="ghost" size="sm">Cancel</Button>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Panel>
      {can(workspace.role, 'business.edit') && <CalendarLink id={workspace.id} calendarKey={hours.calendarKey} />}
    </>
  )
}
