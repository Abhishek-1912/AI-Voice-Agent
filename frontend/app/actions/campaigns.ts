'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { FormState } from '@/app/actions/workspace'
import { change, create, type Move } from '@/lib/campaigns'
import { setInstantAgent } from '@/lib/instant-leads'
import { pool } from '@/lib/db'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const switched: FormState = { ok: false, error: SWITCHED }
const actorOf = (w: { id: number; userId: string; role: string }) => ({ workspaceId: w.id, userId: w.userId, role: w.role })

export async function createCampaign(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const leadIds = [...form.keys()].filter((key) => key.startsWith('lead-')).map((key) => Number(key.slice(5)))
  const made = await create(pool, actorOf(workspace), {
    name: String(form.get('name') ?? ''),
    agentId: Number(form.get('agentId')),
    maxTries: Number(form.get('maxTries')),
    atOnce: Number(form.get('atOnce') ?? 1),
    leadIds,
  })
  if (!made.ok) return made
  redirect(`/app/campaigns/${made.id}`)
}

/** Start, pause or stop, named by the hidden "do" field. */
export async function campaignAction(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const id = Number(form.get('campaignId'))
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Campaign not found.' }
  const result = await change(pool, actorOf(workspace), id, String(form.get('do')) as Move)
  if (!result.ok) return result
  revalidatePath(`/app/campaigns/${id}`)
  return { ok: true }
}

/** Turns "call new leads right away" (TEST MODE) on with the chosen AI employee, or off when none is chosen. */
export async function saveNewLeadCalling(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const chosen = String(form.get('newLeadAgent') ?? '')
  const result = await setInstantAgent(pool, actorOf(workspace), chosen === '' ? null : Number(chosen))
  if (!result.ok) return result
  revalidatePath('/app/campaigns')
  return { ok: true, message: chosen === '' ? 'Switched off' : 'Saved' }
}
