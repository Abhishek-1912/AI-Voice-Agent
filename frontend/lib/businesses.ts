// One person running several businesses, as an agency does. Takes the database, so tests can load it with plain Node.
// Every read starts from the person's own memberships: a business they were not given is never counted.
import type { Pool } from 'pg'

/** A limit, so that one sign-up cannot make businesses without end. */
export const MAX_OWNED = 10

export type Made = { ok: true; id: number } | { ok: false; error: string }

/** A further business for someone who already has one. It gets no free credit: that was given once, on joining. */
export async function createBusiness(pool: Pool, userId: string, name: string): Promise<Made> {
  const clean = name.trim()
  if (!clean || clean.length > 120) return { ok: false, error: 'Enter a business name of up to 120 letters.' }
  const client = await pool.connect()
  try {
    await client.query('begin')
    // The same lock as the first business takes, so two clicks cannot pass the limit together.
    await client.query('select pg_advisory_xact_lock(hashtext($1))', [userId])
    const { rows: [owned] } = await client.query<{ n: number; stopped: boolean }>(
      `select count(*)::int as n, coalesce(bool_or(w.blocked_at is not null), false) as stopped
       from memberships m join workspaces w on w.id = m.workspace_id where m.user_id = $1 and m.role = 'owner'`,
      [userId],
    )
    const refused = owned.stopped
      ? 'One of your businesses is paused. Please contact support before adding another.'
      : owned.n >= MAX_OWNED
        ? `One account can own ${MAX_OWNED} businesses. Please contact support for more.`
        : ''
    if (refused) {
      await client.query('rollback')
      return { ok: false, error: refused }
    }
    const { rows: [made] } = await client.query<{ id: number }>('insert into workspaces (owner_id, name) values ($1, $2) returning id', [userId, clean])
    await client.query(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, [made.id, userId])
    await client.query(`insert into activity (workspace_id, user_id, action) values ($1, $2, 'Added this business')`, [made.id, userId])
    await client.query('commit')
    return { ok: true, id: made.id }
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

export type BusinessNumbers = {
  id: number
  name: string
  role: 'owner' | 'admin'
  paused: boolean
  calls: number
  leads: number
  appointments: number
  balancePaise: number
}

/** The businesses the person owns or is an admin of, with what each has done. A plain member does not see these numbers. */
export async function overview(pool: Pool, userId: string): Promise<BusinessNumbers[]> {
  const { rows } = await pool.query(
    `select w.id, w.name, m.role, w.blocked_at is not null as paused,
       (select count(*)::int from calls c where c.workspace_id = w.id and not c.is_test and c.started_at >= now() - interval '30 days') as calls,
       (select count(*)::int from leads l where l.workspace_id = w.id) as leads,
       (select count(*)::int from appointments a where a.workspace_id = w.id and a.status = 'Confirmed' and a.starts_at >= now()) as appointments,
       (select coalesce(sum(e.amount_paise), 0) from wallet_entries e where e.workspace_id = w.id) as "balancePaise"
     from memberships m join workspaces w on w.id = m.workspace_id
     where m.user_id = $1 and m.role in ('owner', 'admin') and w.deletion_requested_at is null
     order by lower(w.name), w.id`,
    [userId],
  )
  return rows.map((r) => ({ ...r, balancePaise: Number(r.balancePaise) }))
}
