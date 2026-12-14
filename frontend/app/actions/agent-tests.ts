'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { addCase, MAX_CASE_LINES, MAX_CASES, removeCase, runCase } from '@/lib/agents/test-cases'
import { log } from '@/lib/log'
import { can } from '@/lib/permissions'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim()

/** Saves, runs or removes a test case. Which one is in the form's `intent`. */
export async function testCaseAction(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  if (!can(workspace.role, 'callers.edit')) return { ok: false, error: 'Only an owner or admin can change test cases.' }
  const actor = { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role }
  const agentId = Number(form.get('id')) || 0
  const caseId = Number(form.get('case')) || 0
  const intent = field(form, 'intent')
  let message = 'Saved.'
  try {
    if (intent === 'save-case') {
      const name = field(form, 'name')
      const turns = Array.from({ length: MAX_CASE_LINES }, (_, i) => ({
        say: field(form, `t${i}-say`),
        expect: field(form, `t${i}-expect`),
        avoid: field(form, `t${i}-avoid`),
      })).filter((t) => t.say || t.expect || t.avoid)
      if (!name || name.length > 80) return { ok: false, error: 'Give the case a name of up to 80 characters.' }
      if (!turns.length || turns.some((t) => !t.say)) return { ok: false, error: 'Write what the caller says on each line.' }
      if (turns.some((t) => t.say.length > 300 || t.expect.length > 200 || t.avoid.length > 200))
        return { ok: false, error: 'A line is too long.' }
      if (!(await addCase(actor, agentId, name, turns))) return { ok: false, error: `An AI employee can have ${MAX_CASES} test cases.` }
    } else if (intent === 'run-case') {
      const run = await runCase(actor, agentId, caseId)
      if (!run.ok) return { ok: false, error: run.error }
      message = run.passed ? 'It passed.' : 'It failed.'
    } else if (intent === 'delete-case') {
      await removeCase(actor.workspaceId, agentId, caseId)
      message = 'Deleted.'
    } else return { ok: false, error: 'Unknown action' }
  } catch (error) {
    log('error', 'test.case_failed', { workspaceId: actor.workspaceId, error })
    return { ok: false, error: 'Something went wrong. Try again.' }
  }
  revalidatePath('/app/agents', 'layout')
  return { ok: true, message }
}
