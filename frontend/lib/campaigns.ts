// Campaigns in TEST MODE: a list is worked through under the calling rules, with made-up results. No phone rings,
// nothing is charged, and nothing is written to calls or to the limits that real calls will use.
// Plain database access, so tests can use it directly.
import type { Pool, PoolClient } from 'pg'
import { problemWith } from './calling-rules.ts'
import type { Actor } from './consent.ts'
import { consentProblem, settingsFor } from './outbound.ts'
import { can } from './permissions.ts'
import { phoneKey } from './suppression.ts'

export const MAX_CONTACTS = 500
/** How many people one campaign rings at the same moment. Real calling will also be held to the business's plan. */
export const MAX_AT_ONCE = 5
/** How long before an unanswered number is looked at again. The calling rules may still say it must wait longer. */
const RETRY_MS = 3_600_000

export type TestOutcome = 'Interested' | 'Not interested' | 'Call back' | 'No answer' | 'Busy'
const outcomes: TestOutcome[] = ['Interested', 'Not interested', 'Call back', 'No answer', 'No answer', 'Busy']
const madeUp = () => outcomes[Math.floor(Math.random() * outcomes.length)]

type Result = { ok: true } | { ok: false; error: string }
const refused = (error: string) => ({ ok: false as const, error })
const notAllowed = refused('Only an owner or admin can run campaigns.')
const stoppedBusiness = refused('Calls are paused for your business. Please contact support.')

const note = (db: PoolClient, actor: Actor, action: string, detail: string) =>
  db.query('insert into activity (workspace_id, user_id, action, detail) values ($1, $2, $3, $4)', [actor.workspaceId, actor.userId, action, detail])

async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const result = await work(client)
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

export async function create(
  pool: Pool,
  actor: Actor,
  input: { name: string; agentId: number; leadIds: number[]; maxTries: number; atOnce?: number },
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  if (!can(actor.role, 'campaigns.manage')) return notAllowed
  const name = input.name.trim()
  if (!name || name.length > 80) return refused('Enter a name of up to 80 letters.')
  if (![1, 2, 3].includes(input.maxTries)) return refused('Choose 1, 2 or 3 tries.')
  const atOnce = input.atOnce ?? 1
  if (!Number.isInteger(atOnce) || atOnce < 1 || atOnce > MAX_AT_ONCE) return refused(`Choose 1 to ${MAX_AT_ONCE} calls at once.`)
  const chosen = [...new Set(input.leadIds.filter((id) => Number.isInteger(id) && id > 0))]
  if (chosen.length > MAX_CONTACTS) return refused(`Choose at most ${MAX_CONTACTS} people.`)

  return inTransaction(pool, async (client) => {
    const agent = await client.query(`select 1 from ai_callers where id = $1 and workspace_id = $2 and published_version_id is not null and status <> 'archived'`, [
      input.agentId,
      actor.workspaceId,
    ])
    if (!agent.rowCount) return refused('Choose a published AI employee.')
    const leads = await client.query<{ id: number; phone: string; consent: string; stage: string }>(
      'select id, phone, consent, stage from leads where workspace_id = $1 and id = any($2::int[]) order by id',
      [actor.workspaceId, chosen],
    )
    if (!leads.rowCount) return refused('Choose at least one person.')
    const {
      rows: [made],
    } = await client.query<{ id: number }>('insert into campaigns (workspace_id, agent_id, name, max_tries, at_once, created_by) values ($1, $2, $3, $4, $5, $6) returning id', [
      actor.workspaceId,
      input.agentId,
      name,
      input.maxTries,
      atOnce,
      actor.userId,
    ])
    for (const lead of leads.rows) {
      const problem = await consentProblem(client, actor.workspaceId, lead.id, lead)
      await client.query('insert into campaign_contacts (workspace_id, campaign_id, lead_id, status, note) values ($1, $2, $3, $4, $5)', [
        actor.workspaceId,
        made.id,
        lead.id,
        problem ? 'Skipped' : 'Waiting',
        problem ?? '',
      ])
    }
    await note(client, actor, 'Made a test campaign', name)
    return { ok: true as const, id: made.id }
  })
}

const moves = {
  start: { from: ['Draft', 'Paused'], to: 'Running', did: 'Started a test campaign' },
  pause: { from: ['Running'], to: 'Paused', did: 'Paused a test campaign' },
  stop: { from: ['Draft', 'Running', 'Paused'], to: 'Stopped', did: 'Stopped a test campaign' },
} as const
export type Move = keyof typeof moves

export async function change(pool: Pool, actor: Actor, id: number, what: Move): Promise<Result> {
  if (!can(actor.role, 'campaigns.manage')) return notAllowed
  if (!Object.hasOwn(moves, what)) return refused('Unknown action.')
  const move = moves[what]
  return inTransaction(pool, async (client) => {
    const { rows } = await client.query<{ name: string; status: string; blocked: boolean; ready: boolean; waiting: number }>(
      `select c.name, c.status, w.blocked_at is not null as blocked,
         exists (select 1 from ai_callers a where a.id = c.agent_id and a.published_version_id is not null and a.status <> 'archived') as ready,
         (select count(*)::int from campaign_contacts k where k.campaign_id = c.id and k.status = 'Waiting') as waiting
       from campaigns c join workspaces w on w.id = c.workspace_id where c.id = $1 and c.workspace_id = $2 for update of c`,
      [id, actor.workspaceId],
    )
    const campaign = rows[0]
    if (!campaign) return refused('Campaign not found.')
    if (!(move.from as readonly string[]).includes(campaign.status)) return refused(`A ${campaign.status.toLowerCase()} campaign cannot do that.`)
    if (what === 'start') {
      if (campaign.blocked) return stoppedBusiness
      if (!campaign.ready) return refused('The AI employee for this campaign is no longer published.')
      if (!campaign.waiting) return refused('There is nobody to call: every person was skipped.')
    }
    await client.query('update campaigns set status = $2 where id = $1', [id, move.to])
    await note(client, actor, move.did, campaign.name)
    return { ok: true as const }
  })
}

/** One step of one campaign: skips who may no longer be called, and dials up to `at_once` people. */
async function step(client: PoolClient, id: number, now: Date, pick: () => TestOutcome) {
  // Skipped when another process has it: one dialer at a time for one campaign.
  const {
    rows: [campaign],
  } = await client.query<{ workspaceId: number; maxTries: number; atOnce: number }>(
    `select workspace_id as "workspaceId", max_tries as "maxTries", at_once as "atOnce" from campaigns where id = $1 and status = 'Running' for update skip locked`,
    [id],
  )
  if (!campaign) return 0
  const { workspaceId } = campaign
  const settings = await settingsFor(client, workspaceId)
  // Outside calling hours nobody is looked at.
  if (problemWith(settings, now, { today: 0, week: 0 })) return 0

  const { rows: due } = await client.query<{ id: number; leadId: number; tries: number; phone: string; consent: string; stage: string }>(
    `select k.id, k.lead_id as "leadId", k.tries, l.phone, l.consent, l.stage from campaign_contacts k
     join leads l on l.id = k.lead_id and l.workspace_id = k.workspace_id
     where k.campaign_id = $1 and k.status = 'Waiting' and k.next_try_at <= $2 order by k.tries, k.id`,
    [id, now],
  )
  const again = new Date(now.getTime() + RETRY_MS)
  let dialled = 0
  for (const contact of due) {
    // May have changed since the campaign was made.
    const problem = await consentProblem(client, workspaceId, contact.leadId, contact)
    if (problem) {
      await client.query(`update campaign_contacts set status = 'Skipped', note = $2 where id = $1`, [contact.id, problem])
      continue
    }
    const key = phoneKey(contact.phone)
    const lock = await client.query<{ mine: boolean }>('select pg_try_advisory_xact_lock($1, hashtext($2)) as mine', [workspaceId, key])
    if (!lock.rows[0].mine) continue
    const made = await client.query<{ today: number; week: number }>(
      `select count(*) filter (where (attempted_at at time zone 'Asia/Kolkata')::date = ($3::timestamptz at time zone 'Asia/Kolkata')::date)::int as today,
              count(*) filter (where attempted_at > $3::timestamptz - interval '7 days')::int as week
       from campaign_attempts where workspace_id = $1 and phone = $2`,
      [workspaceId, key, now],
    )
    const limit = problemWith(settings, now, made.rows[0])
    if (limit) {
      await client.query('update campaign_contacts set note = $2, next_try_at = $3 where id = $1', [contact.id, limit, again])
      continue
    }
    const outcome = pick()
    const tries = contact.tries + 1
    const missed = outcome === 'No answer' || outcome === 'Busy'
    const status = !missed ? 'Answered' : tries >= campaign.maxTries ? outcome : 'Waiting'
    await client.query('insert into campaign_attempts (workspace_id, campaign_id, phone, attempted_at) values ($1, $2, $3, $4)', [workspaceId, id, key, now])
    await client.query('update campaign_contacts set status = $2, result = $3, note = $4, tries = $5, next_try_at = $6 where id = $1', [
      contact.id,
      status,
      missed ? null : outcome,
      status === 'Waiting' ? `${outcome}. Will try again.` : '',
      tries,
      again,
    ])
    dialled++
    if (dialled >= campaign.atOnce) break
  }
  await client.query(
    `update campaigns set status = 'Completed' where id = $1 and not exists (select 1 from campaign_contacts where campaign_id = $1 and status = 'Waiting')`,
    [id],
  )
  return dialled
}

/** Moves every running campaign on by one call. Returns how many test calls were made. `pick` is for tests. */
export async function advance(pool: Pool, now = new Date(), pick: () => TestOutcome = madeUp) {
  const { rows } = await pool.query<{ id: number }>(
    `select c.id from campaigns c join workspaces w on w.id = c.workspace_id
     where c.status = 'Running' and w.blocked_at is null and w.deletion_requested_at is null order by c.id`,
  )
  let dialled = 0
  for (const { id } of rows) dialled += await inTransaction(pool, (client) => step(client, id, now, pick))
  return dialled
}

export type Summary = {
  id: number
  name: string
  status: string
  maxTries: number
  atOnce: number
  agent: string | null
  total: number
  waiting: number
  answered: number
  interested: number
  missed: number
  skipped: number
}

const summaries = async (pool: Pool, workspaceId: number, id: number | null) => {
  const { rows } = await pool.query<Summary>(
    `select c.id, c.name, c.status, c.max_tries as "maxTries", c.at_once as "atOnce", a.name as agent,
       count(k.id)::int as total,
       count(*) filter (where k.status = 'Waiting')::int as waiting,
       count(*) filter (where k.status = 'Answered')::int as answered,
       count(*) filter (where k.result = 'Interested')::int as interested,
       count(*) filter (where k.status in ('No answer', 'Busy'))::int as missed,
       count(*) filter (where k.status = 'Skipped')::int as skipped
     from campaigns c
     left join ai_callers a on a.id = c.agent_id
     left join campaign_contacts k on k.campaign_id = c.id
     where c.workspace_id = $1 and ($2::int is null or c.id = $2)
     group by c.id, a.name order by c.id desc`,
    [workspaceId, id],
  )
  return rows
}

export const list = (pool: Pool, workspaceId: number) => summaries(pool, workspaceId, null)

export type Contact = { leadId: number; name: string; status: string; result: string | null; note: string; tries: number }

export async function detail(pool: Pool, workspaceId: number, id: number) {
  const [campaign] = await summaries(pool, workspaceId, id)
  if (!campaign) return null
  const { rows: contacts } = await pool.query<Contact>(
    `select k.lead_id as "leadId", l.name, k.status, k.result, k.note, k.tries from campaign_contacts k
     join leads l on l.id = k.lead_id and l.workspace_id = k.workspace_id
     where k.workspace_id = $1 and k.campaign_id = $2 order by k.id`,
    [workspaceId, id],
  )
  return { ...campaign, contacts }
}
