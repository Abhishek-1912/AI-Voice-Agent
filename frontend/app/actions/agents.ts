'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { FormState } from '@/app/actions/workspace'
import { agentLanguages, configFromCaller, detailsToFields, type AgentConfig, type AgentLanguage } from '@/lib/agents/config'
import * as lifecycle from '@/lib/agents/lifecycle'
import { getAgent } from '@/lib/agents/queries'
import { pool } from '@/lib/db'
import { log } from '@/lib/log'
import { templates, type TemplateKey } from '@/lib/templates'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const field = (form: FormData, key: string) => String(form.get(key) ?? '').replaceAll('\r\n', '\n').trim()
const lines = (form: FormData, key: string) => field(form, key).split('\n').map((line) => line.trim()).filter(Boolean)

/** The person and business behind a form, or what to answer when the form belongs to another business. */
async function actorFor(form: FormData) {
  const workspace = await workspaceFor(form)
  return workspace && { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role }
}

async function answer(form: FormData, message: string, run: (actor: lifecycle.Actor, id: number) => Promise<{ ok: true } | lifecycle.Refusal>): Promise<FormState> {
  const actor = await actorFor(form)
  if (!actor) return { ok: false, error: SWITCHED }
  try {
    const result = await run(actor, Number(form.get('id')) || 0)
    if (!result.ok) return { ok: false, error: result.error }
  } catch (error) {
    log('error', 'agent.change_failed', { error })
    return { ok: false, error: 'Could not save. Try again.' }
  }
  revalidatePath('/app/agents', 'layout')
  revalidatePath('/app')
  return { ok: true, message }
}

export async function createAgentAction(_prev: FormState, form: FormData): Promise<FormState> {
  const actor = await actorFor(form)
  if (!actor) return { ok: false, error: SWITCHED }
  const key = field(form, 'template')
  const language = field(form, 'language') as AgentLanguage
  if (!Object.hasOwn(templates, key) || !agentLanguages.includes(language)) return { ok: false, error: 'Choose a template and a language.' }
  const template = templates[key as TemplateKey]
  const config = configFromCaller({ ...template, name: field(form, 'name'), language, greeting: template.greeting[language] })
  const created = await lifecycle.createAgent(pool, actor, { ...config, role: field(form, 'role') })
  if (!created.ok) return { ok: false, error: created.errors ? Object.values(created.errors).join('. ') : created.error }
  revalidatePath('/app/agents', 'layout')
  redirect(`/app/agents/${created.id}`)
}

/** Saves the part of the draft that one tab shows. */
export async function saveDraftAction(_prev: FormState, form: FormData): Promise<FormState> {
  return answer(form, 'Saved to the draft. Publish to use it on calls.', async (actor, id) => {
    const found = await getAgent(actor.workspaceId, id)
    const draft = found?.agent.draft
    const section = field(form, 'section')
    let patch: Partial<AgentConfig> = {}
    if (draft && section === 'basics') patch = { name: field(form, 'name'), role: field(form, 'role') }
    else if (draft && section === 'voice')
      patch = {
        language: field(form, 'language') as AgentLanguage,
        greeting: field(form, 'greeting'),
        // The provider belongs to a chosen voice. With the usual voice there is nothing to remember.
        voice: { provider: field(form, 'voice') ? field(form, 'provider') : '', voice: field(form, 'voice'), pace: Number(field(form, 'pace')) },
        personality: {
          tone: field(form, 'tone') as AgentConfig['personality']['tone'],
          formality: field(form, 'formality') as AgentConfig['personality']['formality'],
          notes: field(form, 'notes'),
        },
      }
    else if (draft && section === 'instructions')
      patch = {
        instructions: field(form, 'instructions'),
        rules: { always: lines(form, 'always'), never: lines(form, 'never') },
        fields: detailsToFields(field(form, 'collect'), draft.fields),
        maxCallSeconds: Math.round(Number(field(form, 'minutes')) * 60),
      }
    const description = section === 'basics' ? field(form, 'description') : undefined
    return lifecycle.saveDraft(pool, actor, id, Number(form.get('revision')), patch, description)
  })
}

export async function publishAction(_prev: FormState, form: FormData): Promise<FormState> {
  return answer(form, 'Published.', (actor, id) => lifecycle.publish(pool, actor, id, Number(form.get('revision')), field(form, 'note')))
}

const moves = { pause: lifecycle.pause, resume: lifecycle.resume, archive: lifecycle.archive, restore: lifecycle.restore }

export async function moveAction(_prev: FormState, form: FormData): Promise<FormState> {
  const move = field(form, 'move')
  if (!Object.hasOwn(moves, move)) return { ok: false, error: 'Unknown action' }
  return answer(form, 'Done.', (actor, id) => moves[move as keyof typeof moves](pool, actor, id))
}

export async function restoreVersionAction(_prev: FormState, form: FormData): Promise<FormState> {
  return answer(form, 'Copied to the draft. Publish it to use it on calls.', (actor, id) =>
    lifecycle.restoreVersion(pool, actor, id, Number(form.get('version')) || 0, Number(form.get('revision'))),
  )
}
