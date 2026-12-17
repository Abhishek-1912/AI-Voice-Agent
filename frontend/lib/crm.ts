// A link to the business's own CRM (Zoho or HubSpot), in TEST MODE: the field matching, and a log of what would be sent.
// Real sending is a constant that is off, so no setting or screen can switch it on; signing in to a CRM is a later,
// separate step. Only a lead's own details are ever put in a message. Plain database access, so tests can use it directly.
import type { Pool } from 'pg'
import type { Actor } from './consent.ts'
import { can } from './permissions.ts'

export const LIVE_ENABLED = false
export const MAX_AT_ONCE = 500

export const providers = { zoho: 'Zoho CRM', hubspot: 'HubSpot' } as const
export type Provider = keyof typeof providers
/** What we hold about a lead. */
export const ours = ['name', 'phone', 'interest', 'budget', 'stage', 'source'] as const
export type Ours = (typeof ours)[number]
export type FieldMap = Record<Ours, string>
export type LeadFields = Record<Ours, string | null>

/** The CRM's own names for these. An empty name means the field is not sent. */
const standard: Record<Provider, FieldMap> = {
  zoho: { name: 'Last_Name', phone: 'Phone', interest: 'Description', budget: 'Budget', stage: 'Lead_Status', source: 'Lead_Source' },
  // HubSpot's own source property cannot be written to, so it is left out until the business picks another.
  hubspot: { name: 'firstname', phone: 'phone', interest: 'message', budget: 'budget', stage: 'hs_lead_status', source: '' },
}
export const standardMap = (provider: Provider): FieldMap => ({ ...standard[provider] })

/** The message for one lead, shaped the way the CRM's own API expects. */
export function payloadFor(provider: Provider, map: FieldMap, lead: LeadFields) {
  const fields: Record<string, string> = {}
  for (const key of ours) {
    const value = lead[key]
    if (map[key] && value) fields[map[key]] = key === 'stage' && provider === 'hubspot' ? value.toUpperCase().replace(/\s+/g, '_') : value
  }
  return provider === 'zoho' ? { data: [fields] } : { properties: { ...fields, lifecyclestage: 'lead' } }
}

type Result = { ok: true } | { ok: false; error: string }
const refused = (error: string) => ({ ok: false as const, error })
const notAllowed = refused('Only an owner or admin can change the CRM link.')

const fieldName = /^[A-Za-z][A-Za-z0-9_]{0,59}$/

/** Saves the CRM and the matching. A blank box takes the CRM's standard name; "-" means do not send that field. */
export async function connect(pool: Pool, actor: Actor, input: { provider: string; map: Record<string, string> }): Promise<Result> {
  if (!can(actor.role, 'crm.manage')) return notAllowed
  if (!Object.hasOwn(providers, input.provider)) return refused('Choose Zoho CRM or HubSpot.')
  const provider = input.provider as Provider
  const map = standardMap(provider)
  for (const [key, raw] of Object.entries(input.map)) {
    if (!(ours as readonly string[]).includes(key)) return refused('Unknown field.')
    const value = String(raw ?? '').trim()
    if (!value) continue
    if (value === '-') {
      if (key === 'name' || key === 'phone') return refused('Name and phone must be sent.')
      map[key as Ours] = ''
    } else if (fieldName.test(value)) map[key as Ours] = value
    else return refused(`“${value.slice(0, 30)}” is not a field name. Use letters, numbers and underscores.`)
  }
  await pool.query(
    `insert into crm_connections (workspace_id, provider, field_map) values ($1, $2, $3)
     on conflict (workspace_id) do update set provider = excluded.provider, field_map = excluded.field_map`,
    [actor.workspaceId, provider, JSON.stringify(map)],
  )
  return { ok: true }
}

export async function disconnect(pool: Pool, actor: Actor): Promise<Result> {
  if (!can(actor.role, 'crm.manage')) return notAllowed
  await pool.query('delete from crm_connections where workspace_id = $1', [actor.workspaceId])
  return { ok: true }
}

export type Connection = { provider: Provider; map: FieldMap }

export async function connection(pool: Pool, workspaceId: number): Promise<Connection | null> {
  const { rows } = await pool.query<{ provider: Provider; map: FieldMap }>('select provider, field_map as map from crm_connections where workspace_id = $1', [workspaceId])
  return rows[0] ?? null
}

/** Writes what would be sent for every lead not yet in the log, as tests. Nothing leaves the website. */
export async function syncNew(pool: Pool, actor: Actor): Promise<{ ok: true; added: number } | { ok: false; error: string }> {
  if (!can(actor.role, 'crm.manage')) return notAllowed
  const link = await connection(pool, actor.workspaceId)
  if (!link) return refused('Connect a CRM first.')
  const { rows } = await pool.query<LeadFields & { id: number }>(
    `select l.id, l.name, l.phone, l.interest, l.budget, l.stage, l.source from leads l
     where l.workspace_id = $1 and not exists (select 1 from crm_sync_log s where s.workspace_id = l.workspace_id and s.lead_id = l.id and s.provider = $2)
     order by l.id limit ${MAX_AT_ONCE}`,
    [actor.workspaceId, link.provider],
  )
  let added = 0
  for (const lead of rows) {
    // A second click at the same moment finds it already there.
    const done = await pool.query(
      `insert into crm_sync_log (workspace_id, lead_id, provider, status, payload) values ($1, $2, $3, 'Test', $4) on conflict do nothing`,
      [actor.workspaceId, lead.id, link.provider, JSON.stringify(payloadFor(link.provider, link.map, lead))],
    )
    added += done.rowCount ?? 0
  }
  return { ok: true, added }
}

export type LogRow = { id: string; leadId: number; name: string; provider: Provider; status: string; payload: Record<string, unknown>; at: Date }

export async function logOf(pool: Pool, workspaceId: number, limit = 50) {
  const { rows } = await pool.query<LogRow>(
    `select s.id, s.lead_id as "leadId", l.name, s.provider, s.status, s.payload, s.created_at as at
     from crm_sync_log s join leads l on l.id = s.lead_id and l.workspace_id = s.workspace_id
     where s.workspace_id = $1 order by s.id desc limit $2`,
    [workspaceId, limit],
  )
  return rows
}

export async function waiting(pool: Pool, workspaceId: number, provider: Provider) {
  const { rows } = await pool.query<{ n: number }>(
    `select count(*)::int as n from leads l where l.workspace_id = $1
       and not exists (select 1 from crm_sync_log s where s.workspace_id = l.workspace_id and s.lead_id = l.id and s.provider = $2)`,
    [workspaceId, provider],
  )
  return rows[0].n
}
