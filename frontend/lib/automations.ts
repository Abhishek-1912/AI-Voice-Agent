// The fixed workflow rules: a reminder before each appointment and a morning summary, both emailed to the owners.
// Run once a minute by every website process. A reminder or summary is claimed with one UPDATE, so only one process sends it.
import 'server-only'
import { pool } from '@/lib/db'
import { log } from '@/lib/log'
import { sendMail } from '@/lib/mailer'

const MAX_TRIES = 5
const zone = 'Asia/Kolkata'
const day = (date: Date) => date.toLocaleString('en-IN', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })
const clock = (date: Date) => date.toLocaleTimeString('en-IN', { timeZone: zone, hour: 'numeric', minute: '2-digit' })

/** Emails every owner of the business. True when at least one email was sent. */
async function tellOwners(workspaceId: number, subject: string, text: string) {
  const { rows } = await pool.query<{ email: string }>(
    `select u.email from memberships m join "user" u on u.id = m.user_id where m.workspace_id = $1 and m.role = 'owner'`,
    [workspaceId],
  )
  let sent = 0
  for (const { email } of rows) if (await sendMail({ to: email, subject, text }).catch(() => false)) sent++
  return sent > 0 || rows.length === 0
}

async function sendReminders() {
  // The reminder counts only appointments booked before its window began: one booked for later today is not "reminded" at once.
  const { rows } = await pool.query<{ id: number; workspaceId: number; name: string; startsAt: Date; business: string }>(`
    update appointments a set reminded_at = now(), reminder_tries = reminder_tries + 1
    from workspaces w
    where w.id = a.workspace_id and w.reminder_hours is not null and w.deletion_requested_at is null and w.blocked_at is null
      and a.reminded_at is null and a.status <> 'Cancelled' and a.reminder_tries < ${MAX_TRIES}
      and a.starts_at > now() and a.starts_at <= now() + make_interval(hours => w.reminder_hours)
      and a.created_at <= a.starts_at - make_interval(hours => w.reminder_hours)
    returning a.id, a.workspace_id as "workspaceId", a.name, a.starts_at as "startsAt", w.name as business`)
  for (const row of rows) {
    const text = [`An appointment is coming up.`, '', `Who: ${row.name}`, `When: ${day(row.startsAt)}`, '', `See it: ${process.env.BETTER_AUTH_URL}/app/appointments`, `To stop these reminders: ${process.env.BETTER_AUTH_URL}/app/workflows`].join('\n')
    // Not sent: it is tried again at the next run, up to MAX_TRIES times.
    if (!(await tellOwners(row.workspaceId, `Appointment reminder: ${row.business}`, text))) await pool.query('update appointments set reminded_at = null where id = $1', [row.id])
  }
}

async function sendSummaries() {
  const { rows } = await pool.query<{ id: number; name: string }>(
    `update workspaces set summary_sent_on = (now() at time zone '${zone}')::date
     where morning_summary and deletion_requested_at is null and blocked_at is null
       and (summary_sent_on is null or summary_sent_on < (now() at time zone '${zone}')::date)
       and extract(hour from now() at time zone '${zone}') >= $1
     returning id, name`,
    [Number(process.env.SUMMARY_HOUR ?? 8)],
  )
  for (const { id, name } of rows) {
    const { rows: today } = await pool.query<{ name: string; startsAt: Date }>(
      `select name, starts_at as "startsAt" from appointments
       where workspace_id = $1 and status <> 'Cancelled' and (starts_at at time zone '${zone}')::date = (now() at time zone '${zone}')::date
       order by starts_at`,
      [id],
    )
    const {
      rows: [calls],
    } = await pool.query<{ total: number; qualified: number }>(
      `select count(*)::int as total, count(*) filter (where qualified)::int as qualified from calls
       where workspace_id = $1 and not is_test and (started_at at time zone '${zone}')::date = (now() at time zone '${zone}')::date - 1`,
      [id],
    )
    const text = [
      `Good morning. Here is today at ${name}.`,
      '',
      `Appointments today: ${today.length}`,
      ...today.map((a) => `  ${clock(a.startsAt)}  ${a.name}`),
      '',
      `Calls yesterday: ${calls.total}`,
      `Qualified leads yesterday: ${calls.qualified}`,
      '',
      `See them: ${process.env.BETTER_AUTH_URL}/app/appointments`,
      `To stop this email: ${process.env.BETTER_AUTH_URL}/app/workflows`,
    ].join('\n')
    // A summary that cannot be sent is not tried again: the next one comes tomorrow.
    if (!(await tellOwners(id, `Today at ${name}`, text))) log('warn', 'summary.not_sent', { workspaceId: id })
  }
}

let running = false

export async function runAutomations() {
  if (running) return
  running = true
  try {
    await sendReminders()
    await sendSummaries()
  } catch (error) {
    log('error', 'automations.failed', { reason: (error as Error).name })
  } finally {
    running = false
  }
}
