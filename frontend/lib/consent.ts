// Leads and the evidence of their consent. Every way a lead is added goes through addLeads, so a lead can never be
// "Verified" without a record of who, when, how and what. Plain database access, so tests can use it directly.
import type { Pool } from 'pg'
import { evidenceFrom, type Evidence, type Method, type Status } from './consent-rules.ts'
import { can } from './permissions.ts'
import { BLOCKED, isSuppressed, suppress } from './suppression.ts'

/** userId is null when a website sent the lead by itself. */
export type Actor = { workspaceId: number; userId: string | null; role: string }

export type NewLead = {
  name: string
  phone: string
  source: string
  stage?: string
  owner?: string
  budget?: string | null
  interest?: string | null
} & ({ status: 'Missing' } | { status: 'Verified' | 'Revoked'; evidence: Evidence })

const statusOf = (status: 'Verified' | 'Revoked'): Status => (status === 'Verified' ? 'granted' : 'withdrawn')

function checked(status: Status, evidence: Evidence) {
  const result = evidenceFrom(status, evidence)
  if (!result.ok) throw new Error(result.error)
  return result.evidence
}

/** Adds the leads that are not in the list yet, each with its consent record, all or none. Returns the new ids. */
export async function addLeads(pool: Pool, actor: Actor, rows: NewLead[], source: string): Promise<number[]> {
  // Checked before anything is written, so one bad row stops the whole batch.
  const ready = rows.map((row) => ({ row, evidence: row.status === 'Missing' ? null : checked(statusOf(row.status), row.evidence) }))
  const client = await pool.connect()
  try {
    await client.query('begin')
    const added: number[] = []
    for (const { row, evidence } of ready) {
      // A number on the Do Not Call list comes back as "Do Not Contact", whatever the form, file or website says.
      const listed = await isSuppressed(client, actor.workspaceId, row.phone)
      const stage = listed ? 'Do Not Contact' : (row.stage ?? 'New')
      const { rows: inserted } = await client.query<{ id: number; phone: string }>(
        `insert into leads (workspace_id, name, phone, source, stage, owner, budget, interest, consent)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict do nothing returning id, phone`,
        [actor.workspaceId, row.name, row.phone, row.source, stage, row.owner ?? 'Unassigned', row.budget ?? null, row.interest ?? null, row.status],
      )
      const lead = inserted[0]
      if (!lead) continue
      added.push(lead.id)
      if (evidence && row.status !== 'Missing') await insertRecord(client, actor, lead, statusOf(row.status), evidence, source)
      if (row.status === 'Revoked') await suppress(client, actor, lead.phone, 'consent_withdrawn')
      else if (stage === 'Do Not Contact') await suppress(client, actor, lead.phone, 'lead_stage')
    }
    await client.query('commit')
    return added
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

type Runner = { query: Pool['query'] }

async function insertRecord(db: Runner, actor: Actor, lead: { id: number; phone: string }, status: Status, evidence: Evidence, source: string) {
  await db.query(
    `insert into consent_records (workspace_id, lead_id, phone, status, method, wording, obtained_on, recorded_by, source)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [actor.workspaceId, lead.id, lead.phone, status, evidence.method, evidence.wording, evidence.obtainedOn, actor.userId, source],
  )
}

/** Records that someone gave or withdrew consent. Anyone may withdraw; undoing a withdrawal needs an owner or admin. */
export async function setConsent(
  pool: Pool,
  actor: Actor,
  leadId: number,
  status: Status,
  input: { method: string; wording: string; obtainedOn: string },
  source: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = evidenceFrom(status, input)
  if (!result.ok) return result
  const client = await pool.connect()
  try {
    await client.query('begin')
    const { rows } = await client.query<{ id: number; phone: string; consent: string }>(
      'select id, phone, consent from leads where id = $1 and workspace_id = $2 for update',
      [leadId, actor.workspaceId],
    )
    const lead = rows[0]
    const refusal = !lead
      ? 'Lead not found.'
      : status === 'granted' && lead.consent === 'Revoked' && !can(actor.role, 'consent.restore')
        ? 'This person withdrew consent. Only an owner or admin can record it again.'
        : status === 'granted' && (await isSuppressed(client, actor.workspaceId, lead.phone))
          ? `${BLOCKED} Take it off the list before recording consent.`
          : null
    if (refusal) {
      await client.query('rollback')
      return { ok: false, error: refusal }
    }
    await insertRecord(client, actor, lead, status, result.evidence, source)
    await client.query(`update leads set consent = $2, last_activity = $3, updated_at = now() where id = $1`, [
      leadId,
      status === 'granted' ? 'Verified' : 'Revoked',
      status === 'granted' ? 'Consent recorded' : 'Consent withdrawn',
    ])
    if (status === 'withdrawn') {
      await suppress(client, actor, lead.phone, 'consent_withdrawn')
      await client.query(`update leads set stage = 'Do Not Contact' where id = $1`, [leadId])
    }
    await client.query('commit')
    return { ok: true }
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

/** A lead's records, newest first. Only for the lead's own business. */
export async function history(pool: Pool, workspaceId: number, leadId: number) {
  const { rows } = await pool.query<{ id: string; status: Status; method: Method; wording: string; obtainedOn: string; recordedAt: Date; who: string | null; source: string }>(
    `select c.id, c.status, c.method, c.wording, to_char(c.obtained_on, 'DD Mon YYYY') as "obtainedOn", c.created_at as "recordedAt", u.name as who, c.source
     from consent_records c left join "user" u on u.id = c.recorded_by
     where c.workspace_id = $1 and c.lead_id = $2 order by c.id desc`,
    [workspaceId, leadId],
  )
  return rows
}
