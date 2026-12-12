import { and, asc, eq, gte, ne, sql } from 'drizzle-orm'
import { connection } from 'next/server'
import { setAppointmentStatus } from '@/app/actions/workspace'
import { Button } from '@/components/ui/button'
import { AppointmentForm } from '@/components/workspace/appointment-form'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { db } from '@/lib/db'
import { appointments, workspaces } from '@/lib/db/schema'
import { clockTime, closedDayNames } from '@/lib/hours'
import { requireWorkspace } from '@/lib/workspace'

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

  return (
    <>
      <PageHeader
        title="Appointments"
        description={`Times your AI caller took. It will not offer a time that is listed here. Slots are 30 minutes, ${clockTime(hours.opens)} to ${clockTime(hours.closes)}.${hours.closedDays ? ` Closed: ${closedDayNames(hours.closedDays).join(', ')}.` : ''}`}
      />
      <Panel title="Add an appointment">
        <AppointmentForm />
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
              {a.status === 'Requested' && (
                <form action={setAppointmentStatus.bind(null, a.id, 'Confirmed')}>
                  <Button type="submit" variant="outline" size="sm">Confirm</Button>
                </form>
              )}
              <form action={setAppointmentStatus.bind(null, a.id, 'Cancelled')}>
                <Button type="submit" variant="ghost" size="sm">Cancel</Button>
              </form>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
