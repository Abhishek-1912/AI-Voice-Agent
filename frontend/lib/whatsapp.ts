// WhatsApp messages in TEST MODE: templates the business writes, and a record of each message. Nothing is sent.
// Real sending is a constant that is off, so no setting or screen can switch it on; a WhatsApp provider is a later,
// separate step. Plain database access, so tests can use it directly.
import type { Pool } from 'pg'
import type { Actor } from './consent.ts'
import { consentProblem } from './outbound.ts'
import { can } from './permissions.ts'

export const LIVE_ENABLED = false
export const MAX_TEMPLATES = 50
export const MAX_PER_DAY = 3
export const PLACEHOLDERS = ['name', 'interest', 'business'] as const

type Result = { ok: true } | { ok: false; error: string }
const refused = (error: string) => ({ ok: false as const, error })
const notAllowed = refused('Only an owner or admin can change the templates.')

/** Fills {{name}}, {{interest}} and {{business}} in. */
export const render = (body: string, values: Record<string, string>) => body.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? '')

export async function addTemplate(pool: Pool, actor: Actor, input: { name: string; body: string }): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  if (!can(actor.role, 'whatsapp.manage')) return notAllowed
  const name = input.name.trim()
  const body = input.body.trim()
  if (!name || name.length > 60) return refused('Enter a name of up to 60 letters.')
  if (!body || body.length > 1000) return refused('Write the message, up to 1000 letters.')
  const unknown = [...body.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).find((key) => !(PLACEHOLDERS as readonly string[]).includes(key))
  if (unknown) return refused(`{{${unknown}}} is not known. Use {{name}}, {{interest}} or {{business}}.`)
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query('select pg_advisory_xact_lock($1, 7)', [actor.workspaceId])
    const { rows } = await client.query<{ n: number }>('select count(*)::int as n from whatsapp_templates where workspace_id = $1', [actor.workspaceId])
    if (rows[0].n >= MAX_TEMPLATES) {
      await client.query('rollback')
      return refused(`You can keep ${MAX_TEMPLATES} templates. Remove one first.`)
    }
    const made = await client.query<{ id: number }>(
      `insert into whatsapp_templates (workspace_id, name, body, created_by) values ($1, $2, $3, $4)
       on conflict do nothing returning id`,
      [actor.workspaceId, name, body, actor.userId],
    )
    await client.query('commit')
    return made.rowCount ? { ok: true, id: made.rows[0].id } : refused('You already have a template with this name.')
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

export async function removeTemplate(pool: Pool, actor: Actor, id: number): Promise<Result> {
  if (!can(actor.role, 'whatsapp.manage')) return notAllowed
  const { rowCount } = await pool.query('delete from whatsapp_templates where id = $1 and workspace_id = $2', [id, actor.workspaceId])
  return rowCount ? { ok: true } : refused('Template not found.')
}

export type Template = { id: number; name: string; body: string }

export async function listTemplates(pool: Pool, workspaceId: number) {
  const { rows } = await pool.query<Template>('select id, name, body from whatsapp_templates where workspace_id = $1 order by lower(name)', [workspaceId])
  return rows
}

/** Writes the message for one lead and keeps it as a test. Anyone in the business may do this. */
export async function send(pool: Pool, actor: Actor, leadId: number, templateId: number): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const fail = async (error: string) => {
      await client.query('rollback')
      return refused(error)
    }
    const { rows } = await client.query<{ name: string; phone: string; interest: string | null; consent: string; stage: string; business: string }>(
      `select l.name, l.phone, l.interest, l.consent, l.stage, w.name as business
       from leads l join workspaces w on w.id = l.workspace_id where l.id = $1 and l.workspace_id = $2 for share of l`,
      [leadId, actor.workspaceId],
    )
    const lead = rows[0]
    if (!lead) return await fail('Lead not found.')
    const found = await client.query<{ body: string }>('select body from whatsapp_templates where id = $1 and workspace_id = $2', [templateId, actor.workspaceId])
    if (!found.rowCount) return await fail('Template not found.')
    // One message at a time for one lead, so the daily limit cannot be passed by two clicks together.
    await client.query('select pg_advisory_xact_lock($1, $2)', [actor.workspaceId, leadId])
    const problem = await consentProblem(client, actor.workspaceId, leadId, lead)
    if (problem) return await fail(problem)
    const today = await client.query<{ n: number }>(
      `select count(*)::int as n from whatsapp_messages where workspace_id = $1 and lead_id = $2
         and (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date`,
      [actor.workspaceId, leadId],
    )
    if (today.rows[0].n >= MAX_PER_DAY) return await fail(`This person already got the most allowed in a day: ${MAX_PER_DAY === 3 ? 'three' : MAX_PER_DAY}.`)
    const body = render(found.rows[0].body, { name: lead.name, interest: lead.interest ?? '', business: lead.business })
    const saved = await client.query<{ id: string }>(
      `insert into whatsapp_messages (workspace_id, lead_id, template_id, body, status, created_by) values ($1, $2, $3, $4, 'Test', $5) returning id`,
      [actor.workspaceId, leadId, templateId, body, actor.userId],
    )
    await client.query('commit')
    return { ok: true, id: saved.rows[0].id }
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

export type Message = { id: string; body: string; status: string; at: Date; who: string | null }

export async function history(pool: Pool, workspaceId: number, leadId: number) {
  const { rows } = await pool.query<Message>(
    `select m.id, m.body, m.status, m.created_at as at, u.name as who from whatsapp_messages m
     left join "user" u on u.id = m.created_by where m.workspace_id = $1 and m.lead_id = $2 order by m.id desc limit 50`,
    [workspaceId, leadId],
  )
  return rows
}
