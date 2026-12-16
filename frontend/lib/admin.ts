import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'

// Everything the owner dashboard reads, for every business. Counts and money only: never a
// business's customers, transcripts or recordings. Callers must have checked requireProductOwner().

const thisMonth = (column: string) =>
  sql.raw(`to_char(${column} at time zone 'Asia/Kolkata', 'YYYY-MM') = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')`)
const paidThisMonth = sql`to_char(paid_on, 'YYYY-MM') = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')`

export async function overview() {
  const {
    rows: [totals],
  } = await db.execute<{
    businesses: number
    newBusinesses: number
    blocked: number
    users: number
    calls: number
    seconds: number
    monthPaise: string
    totalPaise: string
  }>(sql`
    select
      (select count(*) from workspaces)::int as businesses,
      (select count(*) from workspaces where created_at > now() - interval '30 days')::int as "newBusinesses",
      (select count(*) from workspaces where blocked_at is not null)::int as blocked,
      (select count(*) from "user")::int as users,
      (select count(*) from usage_events where ${thisMonth('started_at')})::int as calls,
      (select coalesce(sum(seconds), 0) from usage_events where ${thisMonth('started_at')})::int as seconds,
      (select coalesce(sum(amount_paise), 0) from payments where voided_at is null and ${paidThisMonth}) as "monthPaise",
      (select coalesce(sum(amount_paise), 0) from payments where voided_at is null) as "totalPaise" `)
  return { ...totals, monthPaise: Number(totals.monthPaise), totalPaise: Number(totals.totalPaise) }
}

/** The last 12 months that had a payment, newest first. */
export async function revenueByMonth() {
  const { rows } = await db.execute<{ month: string; payments: number; paise: string }>(sql`
    select to_char(paid_on, 'YYYY-MM') as month, count(*)::int as payments, sum(amount_paise) as paise
    from payments where voided_at is null group by 1 order by 1 desc limit 12`)
  return rows.map((r) => ({ ...r, paise: Number(r.paise) }))
}

export type BusinessRow = {
  id: number
  name: string
  plan: string
  email: string | null
  joined: string
  blocked: boolean
  blockedReason: string
  deleting: boolean
  members: number
  agents: number
  leads: number
  allCalls: number
  appointments: number
  calls: number
  seconds: number
  paise: number
  balance: number
  price: number | null
}

async function businessRows(only?: number): Promise<BusinessRow[]> {
  const { rows } = await db.execute<Omit<BusinessRow, 'paise' | 'balance'> & { paise: string; balance: string }>(sql`
    select w.id, w.name, w.plan,
      (select u.email from memberships m join "user" u on u.id = m.user_id
        where m.workspace_id = w.id and m.role = 'owner' order by m.created_at limit 1) as email,
      to_char(w.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') as joined,
      w.blocked_at is not null as blocked,
      w.blocked_reason as "blockedReason",
      w.deletion_requested_at is not null as deleting,
      (select count(*) from memberships where workspace_id = w.id)::int as members,
      (select count(*) from ai_callers where workspace_id = w.id)::int as agents,
      (select count(*) from leads where workspace_id = w.id)::int as leads,
      (select count(*) from calls where workspace_id = w.id)::int as "allCalls",
      (select count(*) from appointments where workspace_id = w.id)::int as appointments,
      (select count(*) from usage_events where workspace_id = w.id and ${thisMonth('started_at')})::int as calls,
      (select coalesce(sum(seconds), 0) from usage_events where workspace_id = w.id and ${thisMonth('started_at')})::int as seconds,
      (select coalesce(sum(amount_paise), 0) from payments where workspace_id = w.id and voided_at is null) as paise,
      (select coalesce(sum(amount_paise), 0) from wallet_entries where workspace_id = w.id) as balance,
      w.price_paise_per_minute as price
    from workspaces w
    ${only === undefined ? sql`` : sql`where w.id = ${only}`}
    order by w.created_at desc limit 500`)
  return rows.map((r) => ({ ...r, paise: Number(r.paise), balance: Number(r.balance) }))
}

export const allBusinesses = () => businessRows()
export const oneBusiness = async (id: number) => (await businessRows(id))[0]

export async function paymentList(workspaceId?: number) {
  const { rows } = await db.execute<{
    id: number
    workspaceId: number
    business: string | null
    paise: number
    paidOn: string
    method: string
    reference: string
    cancelled: boolean
  }>(sql`
    select p.id, p.workspace_id as "workspaceId", w.name as business, p.amount_paise as paise,
      to_char(p.paid_on, 'DD Mon YYYY') as "paidOn", p.method, p.reference, p.voided_at is not null as cancelled
    from payments p left join workspaces w on w.id = p.workspace_id
    ${workspaceId === undefined ? sql`` : sql`where p.workspace_id = ${workspaceId}`}
    order by p.paid_on desc, p.id desc limit 200`)
  return rows
}
