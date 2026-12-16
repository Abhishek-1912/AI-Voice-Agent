// Changing a lead, its notes and its follow-ups. Plain database access, so tests can use it directly.
import type { Pool } from 'pg'
import type { Actor } from './consent.ts'
import { indianMobile } from './leads-import.ts'
import { redact } from './redact.ts'
import { isSuppressed, phoneKey, suppress } from './suppression.ts'

type Result = { ok: true } | { ok: false; error: string }
export type LeadDetails = { name: string; phone: string; interest: string; budget: string; owner: string }

const limits = { name: 120, interest: 120, budget: 60, owner: 80 } as const
const notFound: Result = { ok: false, error: 'Lead not found.' }

export async function editLead(pool: Pool, actor: Actor, leadId: number, input: LeadDetails): Promise<Result> {
  const next = {
    name: input.name.trim(),
    phone: input.phone.trim(),
    interest: input.interest.trim(),
    budget: input.budget.trim(),
    owner: input.owner.trim() || 'Unassigned',
  }
  if (!next.name) return { ok: false, error: 'Enter a name.' }
  for (const [field, max] of Object.entries(limits))
    if (next[field as keyof typeof limits].length > max) return { ok: false, error: `The ${field} is too long (at most ${max} characters).` }
  const client = await pool.connect()
  const refuse = async (result: Result) => {
    await client.query('rollback')
    return result
  }
  try {
    await client.query('begin')
    const { rows } = await client.query(
      'select name, phone, interest, budget, owner, stage, consent from leads where id = $1 and workspace_id = $2 for update',
      [leadId, actor.workspaceId],
    )
    const was = rows[0]
    if (!was) return await refuse(notFound)
    const moved = next.phone !== was.phone && phoneKey(next.phone) !== phoneKey(was.phone)
    if (moved) {
      const mobile = indianMobile(next.phone)
      if (!mobile) return await refuse({ ok: false, error: 'Enter a 10-digit mobile number' })
      next.phone = mobile
    } else next.phone = was.phone
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter((field) => next[field] !== (was[field] ?? ''))
    if (changed.length === 0) return await refuse({ ok: true })

    // Consent was given for a number, so a new number starts without it. A "no" stays a "no".
    const consent = moved && was.consent === 'Verified' ? 'Missing' : was.consent
    let stage = was.stage
    if (moved) {
      // A request to stop belongs to the person: it follows them to the new number.
      const asked = was.stage === 'Do Not Contact' || was.consent === 'Revoked' || (await isSuppressed(client, actor.workspaceId, was.phone))
      if (asked) await suppress(client, actor, next.phone, 'lead_stage')
      if (asked || (await isSuppressed(client, actor.workspaceId, next.phone))) stage = 'Do Not Contact'
    }
    await client.query(
      `update leads set name = $3, phone = $4, interest = nullif($5, ''), budget = nullif($6, ''), owner = $7, consent = $8, stage = $9,
         last_activity = 'Details changed', updated_at = now()
       where id = $1 and workspace_id = $2`,
      [leadId, actor.workspaceId, next.name, next.phone, next.interest, next.budget, next.owner, consent, stage],
    )
    await client.query(`insert into lead_events (workspace_id, lead_id, kind, text, created_by) values ($1, $2, 'edited', $3, $4)`, [
      actor.workspaceId,
      leadId,
      `Changed ${changed.join(', ')}${consent === was.consent ? '' : '. Consent must be recorded again for the new number'}`,
      actor.userId,
    ])
    await client.query('commit')
    return { ok: true }
  } catch (error) {
    await client.query('rollback')
    if ((error as { code?: string }).code === '23505') return { ok: false, error: 'This phone number is already in your list.' }
    throw error
  } finally {
    client.release()
  }
}

export async function addNote(pool: Pool, actor: Actor, leadId: number, note: string): Promise<Result> {
  const text = redact(note.trim())
  if (!text || text.length > 1000) return { ok: false, error: 'Write a note of up to 1000 characters.' }
  const { rowCount } = await pool.query(
    `insert into lead_events (workspace_id, lead_id, kind, text, created_by)
     select workspace_id, id, 'note', $3, $4 from leads where id = $1 and workspace_id = $2`,
    [leadId, actor.workspaceId, text, actor.userId],
  )
  return rowCount ? { ok: true } : notFound
}

export async function timeline(pool: Pool, workspaceId: number, leadId: number) {
  const { rows } = await pool.query<{ id: string; kind: 'edited' | 'note'; text: string; who: string | null; at: Date }>(
    `select e.id, e.kind, e.text, u.name as who, e.created_at as at
     from lead_events e left join "user" u on u.id = e.created_by
     where e.workspace_id = $1 and e.lead_id = $2 order by e.id desc limit 200`,
    [workspaceId, leadId],
  )
  return rows
}

const realDate = (value: string) => {
  const at = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value
}

export async function addTask(pool: Pool, actor: Actor, leadId: number, title: string, dueOn: string): Promise<Result> {
  const what = redact(title.trim())
  if (!what || what.length > 200) return { ok: false, error: 'Say what to do, in under 200 characters.' }
  if (!realDate(dueOn)) return { ok: false, error: 'Choose a date.' }
  const { rowCount } = await pool.query(
    `insert into lead_tasks (workspace_id, lead_id, title, due_on, created_by)
     select workspace_id, id, $3, $4, $5 from leads where id = $1 and workspace_id = $2`,
    [leadId, actor.workspaceId, what, dueOn, actor.userId],
  )
  return rowCount ? { ok: true } : notFound
}

/** Follow-ups not done yet, the most overdue first. */
export async function openTasks(pool: Pool, workspaceId: number) {
  const { rows } = await pool.query<{ id: string; leadId: number; leadName: string; title: string; dueOn: string }>(
    `select k.id, k.lead_id as "leadId", l.name as "leadName", k.title, to_char(k.due_on, 'YYYY-MM-DD') as "dueOn"
     from lead_tasks k join leads l on l.id = k.lead_id and l.workspace_id = k.workspace_id
     where k.workspace_id = $1 and k.done_at is null order by k.due_on, k.id limit 500`,
    [workspaceId],
  )
  return rows
}

export async function setTaskDone(pool: Pool, actor: Actor, taskId: string | number): Promise<Result> {
  const { rowCount } = await pool.query('update lead_tasks set done_at = now(), done_by = $3 where id = $1 and workspace_id = $2 and done_at is null', [
    taskId,
    actor.workspaceId,
    actor.userId,
  ])
  return rowCount ? { ok: true } : { ok: false, error: 'That follow-up is already done or not found.' }
}
