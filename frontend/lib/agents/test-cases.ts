import 'server-only'
import { createHash } from 'node:crypto'
import { pool } from '@/lib/db'
import { withKnowledge } from './knowledge'
import { agentFor, factsOf } from './runtime'
import { testTurn, type Line } from './text-test'

export const MAX_CASES = 10
export const MAX_CASE_LINES = 5

export type CaseLine = { say: string; expect: string; avoid: string }
export type Result = { passed: boolean; settings: string; turns: { reply: string; why: string }[] }
export type Case = { id: number; name: string; turns: CaseLine[]; lastRunAt: Date | null; lastResult: Result | null }

export async function listCases(workspaceId: number, agentId: number) {
  const { rows } = await pool.query<Case>(
    `select id, name, turns, last_run_at as "lastRunAt", last_result as "lastResult"
     from agent_test_cases where workspace_id = $1 and agent_id = $2 order by id`,
    [workspaceId, agentId],
  )
  return rows
}

/** Changes when anything a test answer is made from does: the draft, its knowledge, or the business's facts. */
export async function fingerprint(workspaceId: number, agentId: number) {
  const found = await agentFor(workspaceId, agentId)
  if (!found) return ''
  const [config, { facts }] = await Promise.all([withKnowledge(pool, workspaceId, found.agent.draft), factsOf(workspaceId)])
  return createHash('sha256').update(JSON.stringify([config, facts])).digest('hex')
}

type Actor = { workspaceId: number; userId: string; role: string }

/** False when the employee already has as many cases as it may, or is not this business's. */
export async function addCase(actor: Actor, agentId: number, name: string, turns: CaseLine[]) {
  const { rowCount } = await pool.query(
    `insert into agent_test_cases (workspace_id, agent_id, name, turns, created_by)
     select $1, a.id, $3, $4, $5 from ai_callers a
     where a.id = $2 and a.workspace_id = $1
       and (select count(*) from agent_test_cases c where c.agent_id = a.id) < $6`,
    [actor.workspaceId, agentId, name, JSON.stringify(turns), actor.userId, MAX_CASES],
  )
  return rowCount === 1
}

export async function removeCase(workspaceId: number, agentId: number, id: number) {
  await pool.query('delete from agent_test_cases where workspace_id = $1 and agent_id = $2 and id = $3', [workspaceId, agentId, id])
}

const has = (text: string, phrase: string) => text.toLocaleLowerCase().includes(phrase.toLocaleLowerCase())

/** Says each line to the draft, as a caller would, and checks what came back. */
export async function runCase(actor: Actor, agentId: number, id: number): Promise<{ ok: true; passed: boolean } | { ok: false; error: string }> {
  const { rows } = await pool.query<{ turns: CaseLine[] }>(
    'select turns from agent_test_cases where workspace_id = $1 and agent_id = $2 and id = $3',
    [actor.workspaceId, agentId, id],
  )
  if (!rows[0]) return { ok: false, error: 'Test case not found' }
  const who = { workspaceId: actor.workspaceId, role: actor.role, agentId, use: 'draft' as const }

  // Taken before the run, so a change made while it runs counts as made after it.
  const settings = await fingerprint(actor.workspaceId, agentId)
  const opening = await testTurn(who, [], {})
  if (!opening.ok) return opening
  const messages: Line[] = [{ role: 'assistant', content: opening.reply }]
  let state: object = opening.state
  const turns: Result['turns'] = []
  for (const line of rows[0].turns) {
    messages.push({ role: 'user', content: line.say })
    const answer = await testTurn(who, messages, state)
    if (!answer.ok) return answer
    messages.push({ role: 'assistant', content: answer.reply.slice(0, 2000) || '—' })
    state = answer.state
    const why = [
      line.expect && !has(answer.reply, line.expect) && `did not say “${line.expect}”`,
      line.avoid && has(answer.reply, line.avoid) && `said “${line.avoid}”`,
    ].filter(Boolean)
    turns.push({ reply: answer.reply, why: why.join(' and ') })
  }
  const result: Result = { passed: turns.every((t) => !t.why), settings, turns }
  await pool.query('update agent_test_cases set last_run_at = now(), last_result = $2 where id = $1', [id, JSON.stringify(result)])
  return { ok: true, passed: result.passed }
}
