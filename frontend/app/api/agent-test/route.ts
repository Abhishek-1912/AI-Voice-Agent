import { testAnswers, testTurn, type Line } from '@/lib/agents/text-test'
import { fail } from '@/lib/api'
import { log } from '@/lib/log'
import { requireWorkspace } from '@/lib/workspace'

const isLine = (line: Line) =>
  (line?.role === 'user' || line?.role === 'assistant') &&
  typeof line.content === 'string' &&
  line.content.trim() !== '' &&
  line.content.length <= (line.role === 'user' ? 1000 : 2000)

// The opening and thirty lines from each side, which is as far as the screen goes.
const MAX_MESSAGES = 61
const MAX_CHARACTERS = 30_000

/** One line of a typed test with an AI employee. The browser holds the conversation and sends it back each time. */
export async function POST(request: Request) {
  const workspace = await requireWorkspace()
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('Not allowed', 415)
  const raw = await request.text()
  if (raw.length > 120_000) return fail('Too large', 413)
  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw) ?? {}
  } catch {
    return fail('Bad request', 400)
  }
  const agentId = Number(body.agentId)
  if (!Number.isInteger(agentId) || agentId <= 0) return fail('AI employee not found', 404)
  const messages = body.messages
  if (!Array.isArray(messages) || messages.length > MAX_MESSAGES || !messages.every(isLine) || messages.reduce((sum, m) => sum + m.content.length, 0) > MAX_CHARACTERS) return fail('This conversation is too long or not understood. Start it again.', 400)
  const who = { workspaceId: workspace.id, role: workspace.role, agentId, use: body.use === 'draft' ? ('draft' as const) : ('published' as const) }
  const lines = messages.map(({ role, content }) => ({ role, content }))

  try {
    if (body.summarise) {
      const result = await testAnswers(who, lines)
      return result.ok ? Response.json({ fields: result.fields }) : fail(result.error, result.status)
    }
    if (lines.length && lines.at(-1)!.role !== 'user') return fail('Bad request', 400)
    const state = body.state && typeof body.state === 'object' ? body.state : {}
    const result = await testTurn(who, lines, state)
    if (!result.ok) return fail(result.error, result.status)
    const { reply, state: next, trace, prompt } = result
    return Response.json({ reply, state: next, trace, prompt })
  } catch (error) {
    log('error', 'test.request_failed', { workspaceId: workspace.id, error })
    return fail('The test failed. Try again.', 500)
  }
}
