import 'server-only'
import { sql } from 'drizzle-orm'
import { PAGE_SIZE } from '@/lib/admin-paging'
import { db } from '@/lib/db'

// Everything the owner dashboard reads, for every business. Counts and money only: never a
// business's customers, transcripts or recordings. Callers must have checked requireProductOwner().

const thisMonth = (column: string) =>
  sql.raw(`to_char(${column} at time zone 'Asia/Kolkata', 'YYYY-MM') = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')`)
/** Payments made with the gateway's test keys are not money. */
const realMoney = sql`provider <> 'razorpay_test'`
const paidThisMonth = sql`to_char(paid_on, 'YYYY-MM') = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')`

export async function overview() {
  const {
    rows: [totals],
  } = await db.execute<{
    businesses: number
    newBusinesses: number
    blocked: number
    users: number
    agents: number
    failed: number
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
      (select count(*) from ai_callers)::int as agents,
      (select count(*) from calls where state = 'FAILED' and ${thisMonth('started_at')})::int as failed,
      (select count(*) from usage_events where ${thisMonth('started_at')})::int as calls,
      (select coalesce(sum(seconds), 0) from usage_events where ${thisMonth('started_at')})::int as seconds,
      (select coalesce(sum(amount_paise), 0) from payments where voided_at is null and ${realMoney} and ${paidThisMonth}) as "monthPaise",
      (select coalesce(sum(amount_paise), 0) from payments where voided_at is null and ${realMoney}) as "totalPaise" `)
  return { ...totals, monthPaise: Number(totals.monthPaise), totalPaise: Number(totals.totalPaise) }
}

/** The last 12 months that had a payment, newest first. */
export async function revenueByMonth() {
  const { rows } = await db.execute<{ month: string; payments: number; paise: string }>(sql`
    select to_char(paid_on, 'YYYY-MM') as month, count(*)::int as payments, sum(amount_paise) as paise
    from payments where voided_at is null and ${realMoney} group by 1 order by 1 desc limit 12`)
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

/** What someone typed, as a "contains" pattern: their % and _ are ordinary letters. */
const containing = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`
const offset = (page: number) => (Math.max(1, page) - 1) * PAGE_SIZE

export type BusinessFilter = { q?: string; status?: string }

const matching = ({ q, status }: BusinessFilter) => sql`
  where true
  ${q ? sql`and (w.name ilike ${containing(q)} or exists (select 1 from memberships m join "user" u on u.id = m.user_id
      where m.workspace_id = w.id and m.role = 'owner' and u.email ilike ${containing(q)}))` : sql``}
  ${status === 'suspended' ? sql`and w.blocked_at is not null` : status === 'active' ? sql`and w.blocked_at is null and w.deletion_requested_at is null` : status === 'deleting' ? sql`and w.deletion_requested_at is not null` : sql``}`

async function businessRows(where: ReturnType<typeof sql>, page = 1): Promise<BusinessRow[]> {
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
      (select coalesce(sum(amount_paise), 0) from payments where workspace_id = w.id and voided_at is null and ${realMoney}) as paise,
      (select coalesce(sum(amount_paise), 0) from wallet_entries where workspace_id = w.id) as balance,
      w.price_paise_per_minute as price
    from workspaces w
    ${where}
    order by w.created_at desc, w.id desc limit ${PAGE_SIZE} offset ${offset(page)}`)
  return rows.map((r) => ({ ...r, paise: Number(r.paise), balance: Number(r.balance) }))
}

export async function businessList(filter: BusinessFilter, page: number) {
  const {
    rows: [{ total }],
  } = await db.execute<{ total: number }>(sql`select count(*)::int as total from workspaces w ${matching(filter)}`)
  return { rows: await businessRows(matching(filter), page), total }
}
export const oneBusiness = async (id: number) => (await businessRows(sql`where w.id = ${id}`))[0]

export async function userList(q: string, page: number) {
  const where = q ? sql`where u.name ilike ${containing(q)} or u.email ilike ${containing(q)}` : sql``
  const {
    rows: [{ total }],
  } = await db.execute<{ total: number }>(sql`select count(*)::int as total from "user" u ${where}`)
  const { rows } = await db.execute<{
    id: string
    name: string
    email: string
    verified: boolean
    disabled: boolean
    joined: string
    seen: string | null
    businesses: string | null
  }>(sql`
    select u.id, u.name, u.email, u."emailVerified" as verified, u."disabledAt" is not null as disabled,
      to_char(u."createdAt" at time zone 'Asia/Kolkata', 'DD Mon YYYY') as joined,
      (select to_char(max(s."createdAt") at time zone 'Asia/Kolkata', 'DD Mon YYYY') from session s where s."userId" = u.id) as seen,
      (select string_agg(w.name || ' (' || m.role || ')', ', ' order by w.name)
         from memberships m join workspaces w on w.id = m.workspace_id where m.user_id = u.id) as businesses
    from "user" u ${where}
    order by u."createdAt" desc, u.id limit ${PAGE_SIZE} offset ${offset(page)}`)
  return { rows, total }
}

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
    test: boolean
  }>(sql`
    select p.id, p.workspace_id as "workspaceId", w.name as business, p.amount_paise as paise,
      to_char(p.paid_on, 'DD Mon YYYY') as "paidOn", p.method, p.reference, p.voided_at is not null as cancelled, p.provider = 'razorpay_test' as test
    from payments p left join workspaces w on w.id = p.workspace_id
    ${workspaceId === undefined ? sql`` : sql`where p.workspace_id = ${workspaceId}`}
    order by p.paid_on desc, p.id desc limit 200`)
  return rows
}

/** Every business, for a "choose one" list. */
export async function businessOptions() {
  const { rows } = await db.execute<{ id: number; name: string }>(sql`select id, name from workspaces order by name, id`)
  return rows
}

export async function walletBalances() {
  const { rows } = await db.execute<{ id: number; name: string; paise: string }>(sql`
    select w.id, w.name, coalesce(sum(e.amount_paise), 0) as paise
    from workspaces w left join wallet_entries e on e.workspace_id = w.id
    group by w.id order by 3, w.name limit 200`)
  return rows.map((r) => ({ ...r, paise: Number(r.paise) }))
}

/** Money added to wallets: payments, free credit and the welcome credit. */
export async function recentTopUps() {
  const { rows } = await db.execute<{ id: number; business: string | null; kind: string; paise: string; at: string }>(sql`
    select e.id, w.name as business, e.kind, e.amount_paise as paise, to_char(e.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') as at
    from wallet_entries e left join workspaces w on w.id = e.workspace_id
    where e.amount_paise > 0 order by e.id desc limit 50`)
  return rows.map((r) => ({ ...r, paise: Number(r.paise) }))
}

const last30Days = sql`started_at > now() - interval '30 days'`

/** Calls of every business over 30 days: states and reasons only, never who was called or what was said. */
export async function callMonitor() {
  const states = await db.execute<{ state: string; test: boolean; n: number }>(sql`
    select state, is_test as test, count(*)::int as n from calls where ${last30Days} group by 1, 2 order by 1, 2`)
  const reasons = await db.execute<{ reason: string; n: number }>(sql`
    select coalesce(nullif(state_reason, ''), 'no reason given') as reason, count(*)::int as n from calls
    where ${last30Days} and state = 'FAILED' group by 1 order by 2 desc limit 20`)
  const businesses = await db.execute<{ id: number; name: string; calls: number; failed: number }>(sql`
    select w.id, w.name, count(*)::int as calls, count(*) filter (where c.state = 'FAILED')::int as failed
    from calls c join workspaces w on w.id = c.workspace_id where c.${last30Days}
    group by w.id order by 4 desc, 3 desc limit 50`)
  const recent = await db.execute<{ id: number; business: string; state: string; reason: string | null; seconds: number; test: boolean; at: string }>(sql`
    select c.id, w.name as business, c.state, c.state_reason as reason, c.duration_sec as seconds, c.is_test as test,
      to_char(c.started_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') as at
    from calls c join workspaces w on w.id = c.workspace_id
    where c.state = 'FAILED' order by c.started_at desc limit 50`)
  return { states: states.rows, reasons: reasons.rows, businesses: businesses.rows, recent: recent.rows }
}

export type UsageTotals = { sttSeconds: number; llmIn: number; llmOut: number; ttsCharacters: number; calls: number }

/** What the AI used this month, by business and by the models used. */
export async function aiUsage() {
  const sums = sql`count(*)::int as calls, sum(u.stt_seconds)::float as "sttSeconds", sum(u.llm_in)::float as "llmIn",
    sum(u.llm_out)::float as "llmOut", sum(u.tts_characters)::float as "ttsCharacters" `
  const month = thisMonth('u.created_at')
  const businesses = await db.execute<UsageTotals & { id: number; name: string | null }>(sql`
    select u.workspace_id as id, w.name, ${sums} from ai_usage u left join workspaces w on w.id = u.workspace_id
    where ${month} group by 1, 2 order by sum(u.stt_seconds) desc limit 200`)
  const models = await db.execute<UsageTotals & { stt: string; llm: string; tts: string }>(sql`
    select u.stt, u.llm, u.tts, ${sums} from ai_usage u where ${month} group by 1, 2, 3 order by calls desc limit 50`)
  return { businesses: businesses.rows, models: models.rows }
}
