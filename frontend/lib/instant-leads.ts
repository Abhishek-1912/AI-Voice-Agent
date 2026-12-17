// Calling a new lead right away, in TEST MODE. A business picks one AI employee; every new lead from the enquiry link then
// joins the business's own "New leads" campaign. That campaign is run by the same dialer as any other, so consent, the Do Not
// Call list, calling hours, days and holidays all apply, and no phone rings. Plain database access, so tests can use it directly.
import type { Pool, PoolClient } from 'pg'
import { consentProblem } from './outbound.ts'
import { can } from './permissions.ts'

type Actor = { workspaceId: number; userId?: string | null; role: string }
type Result = { ok: true } | { ok: false; error: string }
const refused = (error: string) => ({ ok: false as const, error })

export const INSTANT_CAMPAIGN_NAME = 'New leads (TEST MODE)'

/** Which AI employee answers new leads, or null when the setting is off. */
export async function instantStatus(pool: Pool | PoolClient, workspaceId: number) {
  const { rows } = await pool.query<{ agentId: number; agentName: string }>(
    `select a.id as "agentId", a.name as "agentName" from workspaces w join ai_callers a on a.id = w.instant_agent_id where w.id = $1`,
    [workspaceId],
  )
  return rows[0] ? { agentId: rows[0].agentId, agentName: rows[0].agentName } : null
}

/** Turns the setting on with a published AI employee of this business, or off with null. Off pauses the campaign. */
export async function setInstantAgent(pool: Pool, actor: Actor, agentId: number | null): Promise<Result> {
  if (!can(actor.role, 'campaigns.manage')) return refused('Only an owner or admin can change this.')
  const client = await pool.connect()
  try {
    await client.query('begin')
    if (agentId === null) {
      await client.query('update workspaces set instant_agent_id = null where id = $1', [actor.workspaceId])
      await client.query(`update campaigns set status = 'Paused' where workspace_id = $1 and is_instant and status = 'Running'`, [actor.workspaceId])
    } else {
      const agent = await client.query(`select 1 from ai_callers where id = $1 and workspace_id = $2 and published_version_id is not null and status <> 'archived'`, [
        agentId,
        actor.workspaceId,
      ])
      if (!agent.rowCount) {
        await client.query('rollback')
        return refused('Choose a published AI employee.')
      }
      await client.query('update workspaces set instant_agent_id = $2 where id = $1', [actor.workspaceId, agentId])
      await client.query(`update campaigns set agent_id = $2 where workspace_id = $1 and is_instant`, [actor.workspaceId, agentId])
    }
    if (actor.userId)
      await client.query('insert into activity (workspace_id, user_id, action, detail) values ($1, $2, $3, $4)', [
        actor.workspaceId,
        actor.userId,
        agentId === null ? 'Stopped calling new leads right away' : 'Started calling new leads right away (TEST MODE)',
        '',
      ])
    await client.query('commit')
    return { ok: true }
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

/**
 * Puts new leads in the business's "New leads" campaign, if the setting is on. A person who may not be called (no consent,
 * on the Do Not Call list) is added as skipped, with the reason, so it is visible why nobody rang. Never throws into the caller.
 */
export async function queueNewLeads(pool: Pool, workspaceId: number, leadIds: number[]): Promise<number> {
  if (!leadIds.length) return 0
  const client = await pool.connect()
  try {
    await client.query('begin')
    const { rows: setting } = await client.query<{ agentId: number | null }>('select instant_agent_id as "agentId" from workspaces where id = $1 for update', [workspaceId])
    const agentId = setting[0]?.agentId
    if (!agentId) {
      await client.query('rollback')
      return 0
    }
    await client.query(
      `insert into campaigns (workspace_id, agent_id, name, max_tries, at_once, is_instant, status)
       values ($1, $2, $3, 2, 1, true, 'Running') on conflict do nothing`,
      [workspaceId, agentId, INSTANT_CAMPAIGN_NAME],
    )
    const {
      rows: [campaign],
    } = await client.query<{ id: number }>('select id from campaigns where workspace_id = $1 and is_instant for update', [workspaceId])
    const { rows: leads } = await client.query<{ id: number; phone: string; consent: string; stage: string }>(
      'select id, phone, consent, stage from leads where workspace_id = $1 and id = any($2::int[]) order by id',
      [workspaceId, leadIds],
    )
    let queued = 0
    for (const lead of leads) {
      const problem = await consentProblem(client, workspaceId, lead.id, lead)
      const added = await client.query(
        `insert into campaign_contacts (workspace_id, campaign_id, lead_id, status, note) values ($1, $2, $3, $4, $5) on conflict do nothing`,
        [workspaceId, campaign.id, lead.id, problem ? 'Skipped' : 'Waiting', problem ?? ''],
      )
      queued += added.rowCount ?? 0
    }
    // A campaign that finished, was paused or was stopped runs again while the setting is on and someone is waiting.
    await client.query(
      `update campaigns set status = 'Running', agent_id = $2
       where id = $1 and status <> 'Running' and exists (select 1 from campaign_contacts where campaign_id = $1 and status = 'Waiting')`,
      [campaign.id, agentId],
    )
    await client.query('commit')
    return queued
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}
