import { platformEnv } from '@/lib/platform-settings'
import 'server-only'
import { pool } from '@/lib/db'
import { log } from '@/lib/log'
import { can } from '@/lib/permissions'
import { voice } from '@/lib/voice'
import { collectOf } from './config'
import { agentFor, factsOf, settingsFor } from './runtime'

export type Line = { role: 'user' | 'assistant'; content: string }
export type Trace = { by: 'opening' | 'rules' | 'model'; notes: string[]; read: string | null; verdict: string | null; handoff: string; ms: number }
export type Turn = { reply: string; state: Record<string, unknown>; trace: Trace; prompt?: string }
export type Field = { label: string; value: string }

type Who = { workspaceId: number; role: string; agentId: number; use: 'published' | 'draft' }
type Refused = { ok: false; status: number; error: string }
const refused = (status: number, error: string): Refused => ({ ok: false, status, error })
const busy = () => refused(429, 'Too many tests are running. Wait a moment and try again.')
const unreachable = () => refused(502, 'The test did not get an answer. Check that the voice service is running (start.sh).')

async function settings({ workspaceId, role, agentId, use }: Who) {
  const found = await agentFor(workspaceId, agentId)
  if (!found) return refused(404, 'AI employee not found')
  return settingsFor(found, role, use)
}

/** Counts one test message against the business's day (India time). False when the day's are used up. */
const paused = () => refused(403, 'Testing is paused for your business. Please contact support.')
async function suspended(workspaceId: number) {
  const { rows } = await pool.query('select 1 from workspaces where id = $1 and blocked_at is not null', [workspaceId])
  return rows.length > 0
}

async function spend(workspaceId: number) {
  const limit = Number((await platformEnv()).ORG_DAILY_TEST_MESSAGES || 200)
  if (!(limit > 0)) return false
  const { rowCount } = await pool.query(
    `insert into test_usage (workspace_id, day, messages) values ($1, (now() at time zone 'Asia/Kolkata')::date, 1)
     on conflict (workspace_id, day) do update set messages = test_usage.messages + 1 where test_usage.messages < $2`,
    [workspaceId, limit],
  )
  return rowCount === 1
}
const usedUp = () => refused(429, 'Today’s test messages are used up. Try again tomorrow.')

/** One line of a typed test. Nothing about it is saved: the caller of this holds the conversation. */
export async function testTurn(who: Who, messages: Line[], state: object): Promise<({ ok: true } & Turn) | Refused> {
  const chosen = await settings(who)
  if (!chosen.ok) return refused(chosen.status, chosen.error)
  // The opening is our own words, so it costs nothing and is not counted.
  if (await suspended(who.workspaceId)) return paused()
  if (messages.length && !(await spend(who.workspaceId))) return usedUp()
  const { facts, booked } = await factsOf(who.workspaceId)
  const response = await voice('/live/chat', {
    method: 'POST',
    body: { workspaceId: who.workspaceId, agent: chosen.config, business: facts, context: { booked }, messages, state },
  }).catch(() => null)
  if (response?.status === 429) return busy()
  if (response?.status === 422) return refused(400, 'This test can no longer go on. Start it again.')
  if (!response?.ok) {
    log('warn', 'test.no_answer', { workspaceId: who.workspaceId, status: response?.status ?? 'unreachable' })
    return unreachable()
  }
  const turn: Turn = await response.json()
  // The full instructions are for those who can change them.
  if (!can(who.role, 'callers.edit')) {
    delete turn.prompt
    turn.trace.notes = []
  }
  return { ok: true, ...turn }
}

/** What the lead questions would have collected from this conversation. */
export async function testAnswers(who: Who, messages: Line[]): Promise<{ ok: true; fields: Field[] } | Refused> {
  const chosen = await settings(who)
  if (!chosen.ok) return refused(chosen.status, chosen.error)
  if (!messages.some((m) => m.role === 'user')) return { ok: true, fields: [] }
  if (await suspended(who.workspaceId)) return paused()
  if (!(await spend(who.workspaceId))) return usedUp()
  const transcript = messages.map((m) => ({ speaker: m.role === 'user' ? 'Caller' : 'AI', text: m.content, t: '' }))
  const response = await voice('/live/summary', { method: 'POST', body: { transcript, collect: collectOf(chosen.config), testOf: who.workspaceId } }).catch(
    () => null,
  )
  if (response?.status === 429) return busy()
  if (!response?.ok) return unreachable()
  const { fields } = (await response.json()) as { fields: Field[] }
  return { ok: true, fields }
}
