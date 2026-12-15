'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { FormState } from '@/app/actions/workspace'
import { record } from '@/lib/activity'
import { agentLanguages, configFromCaller, MAX_FIELDS, type AgentConfig, type AgentLanguage } from '@/lib/agents/config'
import { assignChannel, copyAgent } from '@/lib/agents/channels'
import * as lifecycle from '@/lib/agents/lifecycle'
import { getAgent } from '@/lib/agents/queries'
import { pool } from '@/lib/db'
import { log } from '@/lib/log'
import { can } from '@/lib/permissions'
import { templates, type TemplateKey } from '@/lib/templates'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const field = (form: FormData, key: string) => String(form.get(key) ?? '').replaceAll('\r\n', '\n').trim()
const lines = (form: FormData, key: string) => field(form, key).split('\n').map((line) => line.trim()).filter(Boolean)

/** The lead questions of a form, in the order shown. A row without a question is dropped; a new one gets a key. */
function questions(form: FormData): AgentConfig['fields'] | null {
  const rows = Array.from({ length: MAX_FIELDS }, (_, i) => ({
    key: field(form, `q${i}-key`),
    label: field(form, `q${i}-label`),
    ask: field(form, `q${i}-ask`),
    required: form.has(`q${i}-required`),
  })).filter((row) => row.label || row.ask)
  if (rows.some((row) => !row.label)) return null
  const used = new Set(rows.map((row) => row.key))
  let n = 0
  return rows.map((row) => {
    if (row.key) return row
    while (used.has(`f${++n}`));
    return { ...row, key: `f${n}` }
  })
}

/** The person and business behind a form, or what to answer when the form belongs to another business. */
async function actorFor(form: FormData) {
  const workspace = await workspaceFor(form)
  return workspace && { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role }
}

type Answer = { ok: true } | { ok: false; error: string }

/** What goes in the activity record: the change, with the name of the employee it was made to. */
async function note(actor: lifecycle.Actor, id: number, action: string) {
  const { rows } = await pool.query<{ name: string }>('select name from ai_callers where id = $1 and workspace_id = $2', [id, actor.workspaceId])
  await record(actor.workspaceId, actor.userId, action, rows[0]?.name ?? '')
}

async function answer(form: FormData, message: string, run: (actor: lifecycle.Actor, id: number) => Promise<Answer>, action?: string): Promise<FormState> {
  const actor = await actorFor(form)
  if (!actor) return { ok: false, error: SWITCHED }
  try {
    const id = Number(form.get('id')) || 0
    const result = await run(actor, id)
    if (!result.ok) return { ok: false, error: result.error }
    if (action) await note(actor, id, action)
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
  await note(actor, created.id, 'Created an AI employee')
  revalidatePath('/app/agents', 'layout')
  redirect(`/app/agents/${created.id}`)
}

/** Saves the part of the draft that one tab shows. */
export async function saveDraftAction(_prev: FormState, form: FormData): Promise<FormState> {
  const section = field(form, 'section')
  const asked = section === 'capabilities' ? questions(form) : []
  if (!asked) return { ok: false, error: 'Write what to find out for each question, or remove the question.' }
  return answer(form, 'Saved to the draft. Publish to use it on calls.', async (actor, id) => {
    const found = await getAgent(actor.workspaceId, id)
    const draft = found?.agent.draft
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
    else if (draft && section === 'knowledge')
      patch = { knowledgeIds: [...form.keys()].flatMap((key) => (/^k\d+$/.test(key) ? [Number(key.slice(1))] : [])) }
    else if (draft && section === 'capabilities')
      patch = { capabilities: { booking: form.has('booking'), qualification: form.has('qualification') }, fields: asked }
    else if (draft && section === 'handoff')
      patch = {
        handoff: {
          enabled: form.has('enabled'),
          onRequest: form.has('onRequest'),
          topics: lines(form, 'topics'),
          message: field(form, 'message'),
          notifyUserId: field(form, 'notify') || null,
        },
      }
    else if (draft && section === 'instructions')
      patch = {
        instructions: field(form, 'instructions'),
        rules: { always: lines(form, 'always'), never: lines(form, 'never') },
        maxCallSeconds: Math.round(Number(field(form, 'minutes')) * 60),
      }
    const description = section === 'basics' ? field(form, 'description') : undefined
    return lifecycle.saveDraft(pool, actor, id, Number(form.get('revision')), patch, description)
  })
}

export async function publishAction(_prev: FormState, form: FormData): Promise<FormState> {
  return answer(form, 'Published.', (actor, id) => lifecycle.publish(pool, actor, id, Number(form.get('revision')), field(form, 'note')), 'Published an AI employee')
}

const moves = {
  pause: [lifecycle.pause, 'Paused an AI employee'],
  resume: [lifecycle.resume, 'Resumed an AI employee'],
  archive: [lifecycle.archive, 'Archived an AI employee'],
  restore: [lifecycle.restore, 'Restored an AI employee'],
} as const

export async function moveAction(_prev: FormState, form: FormData): Promise<FormState> {
  const move = field(form, 'move')
  if (!Object.hasOwn(moves, move)) return { ok: false, error: 'Unknown action' }
  const [run, action] = moves[move as keyof typeof moves]
  return answer(form, 'Done.', (actor, id) => run(pool, actor, id), action)
}

export async function restoreVersionAction(_prev: FormState, form: FormData): Promise<FormState> {
  const version = Number(form.get('version')) || 0
  return answer(
    form,
    'Copied to the draft. Publish it to use it on calls.',
    (actor, id) => lifecycle.restoreVersion(pool, actor, id, version, Number(form.get('revision'))),
    `Copied version ${version} to the draft`,
  )
}

export async function channelAction(_prev: FormState, form: FormData): Promise<FormState> {
  const use = form.get('use') === '1'
  return answer(form, 'Done.', (actor, id) => assignChannel(pool, actor, field(form, 'channel'), id, use), use ? 'Put an AI employee on a channel' : 'Took an AI employee off a channel')
}

/** Copies an employee to another business this person may change. */
export async function copyAgentAction(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  // Only a business the person is a member of, with their role there.
  const to = workspace.organizations.find((o) => o.id === Number(form.get('to')) && o.id !== workspace.id && can(o.role, 'callers.edit'))
  if (!to) return { ok: false, error: 'You cannot copy to that business.' }
  return answer(form, `Copied to ${to.name} as a draft. Switch to that business to finish and publish it.`, (actor, id) =>
    copyAgent(pool, actor, { workspaceId: to.id, userId: actor.userId, role: to.role }, id),
    'Copied an AI employee to another business',
  )
}
