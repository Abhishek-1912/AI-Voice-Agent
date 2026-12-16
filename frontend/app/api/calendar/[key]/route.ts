import { and, asc, eq, gte, isNull, ne, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { appointments, workspaces } from '@/lib/db/schema'
import { toIcs } from '@/lib/ics'

const unknown = () => new Response('Unknown link', { status: 404 })

// Calendar apps read the appointments from here again and again. The long key in the link is the password.
export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  if (!/^[0-9a-f]{32}$/.test(key)) return unknown()
  const [business] = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(and(eq(workspaces.calendarKey, key), isNull(workspaces.deletionRequestedAt)))
  if (!business) return unknown()
  const list = await db
    .select()
    .from(appointments)
    .where(
      and(
        eq(appointments.workspaceId, business.id),
        ne(appointments.status, 'Cancelled'),
        gte(appointments.startsAt, sql`now() - interval '30 days'`),
      ),
    )
    .orderBy(asc(appointments.startsAt))
    .limit(2000)
  const body = toIcs(
    business.name,
    list.map((a) => ({
      id: a.id,
      title: a.name,
      // A booking without a number carries a dash.
      details: a.phone === '—' ? '' : `Phone: ${a.phone}`,
      startsAt: a.startsAt,
      createdAt: a.createdAt,
      confirmed: a.status !== 'Requested',
    })),
  )
  return new Response(body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, no-store' } })
}
