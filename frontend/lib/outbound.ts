// The one gate every outbound phone call must pass, on the server. No phone company is connected and it is off:
// switching it on is a later, separate decision (provider, TRAI and DLT rules confirmed by a lawyer).
import type { Pool } from 'pg'
import { problemWith, settingsProblem, type Settings } from './calling-rules.ts'
import { can } from './permissions.ts'
import { BLOCKED, isSuppressed, phoneKey } from './suppression.ts'

/** A constant, not a setting, so no environment variable or screen can turn real calling on. */
export const OUTBOUND_ENABLED = false

type Runner = { query: Pool['query'] }

export async function settingsFor(db: Runner, workspaceId: number): Promise<Settings> {
  const { rows } = await db.query<Settings>(
    'select call_from_min as "from", call_to_min as "to", calls_per_day as "perDay", calls_per_week as "perWeek", call_closed_days as "closedDays", call_holidays as holidays from workspaces where id = $1',
    [workspaceId],
  )
  return rows[0]
}

export async function saveSettings(
  db: Runner,
  actor: { workspaceId: number; role: string },
  settings: Settings,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!can(actor.role, 'business.edit')) return { ok: false, error: 'Only an owner or admin can change the calling rules.' }
  const problem = settingsProblem(settings)
  if (problem) return { ok: false, error: problem }
  await db.query(
    'update workspaces set call_from_min = $2, call_to_min = $3, calls_per_day = $4, calls_per_week = $5, call_closed_days = $6, call_holidays = $7 where id = $1',
    [actor.workspaceId, settings.from, settings.to, settings.perDay, settings.perWeek, settings.closedDays ?? 0, [...new Set(settings.holidays ?? [])].sort()],
  )
  return { ok: true }
}

/** Why this person may not be called at all, or null: the do-not-call list, their wishes and proof of consent. */
export async function consentProblem(db: Runner, workspaceId: number, leadId: number, lead: { phone: string; consent: string; stage: string }) {
  if (await isSuppressed(db, workspaceId, lead.phone)) return BLOCKED
  if (lead.stage === 'Do Not Contact') return 'This person asked not to be contacted.'
  if (lead.consent !== 'Verified') return 'This lead has no verified consent.'
  const proof = await db.query(`select status from consent_records where workspace_id = $1 and lead_id = $2 order by id desc limit 1`, [workspaceId, leadId])
  return proof.rows[0]?.status === 'granted' ? null : 'There is no proof of consent for this lead. Record it first.'
}

/**
 * Checks everything and, if the call may be made, counts the attempt, in one step so two requests cannot both pass.
 * `enabled` is for tests of the rules; the app never passes it.
 */
export async function reserve(
  pool: Pool,
  workspaceId: number,
  leadId: number,
  now = new Date(),
  { enabled = OUTBOUND_ENABLED }: { enabled?: boolean } = {},
): Promise<{ ok: true; phone: string } | { ok: false; error: string }> {
  if (!enabled) return { ok: false, error: 'Outbound phone calling is not switched on.' }
  const client = await pool.connect()
  try {
    await client.query('begin')
    const refuse = async (error: string) => {
      await client.query('rollback')
      return { ok: false as const, error }
    }
    const { rows } = await client.query<{ phone: string; consent: string; stage: string }>(
      'select phone, consent, stage from leads where id = $1 and workspace_id = $2 for share',
      [leadId, workspaceId],
    )
    const lead = rows[0]
    if (!lead) return await refuse('Lead not found.')
    const key = phoneKey(lead.phone)
    // One decision at a time for one number.
    await client.query('select pg_advisory_xact_lock($1, hashtext($2))', [workspaceId, key])
    const blocked = await consentProblem(client, workspaceId, leadId, lead)
    if (blocked) return await refuse(blocked)

    const made = await client.query<{ today: number; week: number }>(
      `select count(*) filter (where (attempted_at at time zone 'Asia/Kolkata')::date = ($3::timestamptz at time zone 'Asia/Kolkata')::date)::int as today,
              count(*) filter (where attempted_at > $3::timestamptz - interval '7 days')::int as week
       from outbound_attempts where workspace_id = $1 and phone = $2`,
      [workspaceId, key, now],
    )
    const problem = problemWith(await settingsFor(client, workspaceId), now, made.rows[0])
    if (problem) return await refuse(problem)

    await client.query('insert into outbound_attempts (workspace_id, phone, attempted_at) values ($1, $2, $3)', [workspaceId, key, now])
    await client.query('commit')
    return { ok: true, phone: lead.phone }
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}
