'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { pool } from '@/lib/db'
import { addTemplate, removeTemplate, send } from '@/lib/whatsapp'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const switched: FormState = { ok: false, error: SWITCHED }
const actorOf = (w: { id: number; userId: string; role: string }) => ({ workspaceId: w.id, userId: w.userId, role: w.role })

export async function saveTemplate(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const made = await addTemplate(pool, actorOf(workspace), { name: String(form.get('name') ?? ''), body: String(form.get('body') ?? '') })
  if (!made.ok) return made
  revalidatePath('/app/whatsapp')
  return { ok: true, message: 'Template saved' }
}

export async function deleteTemplate(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const result = await removeTemplate(pool, actorOf(workspace), Number(form.get('templateId')))
  if (!result.ok) return result
  revalidatePath('/app/whatsapp')
  return { ok: true }
}

export async function sendWhatsApp(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const leadId = Number(form.get('leadId'))
  const result = await send(pool, actorOf(workspace), leadId, Number(form.get('templateId')))
  if (!result.ok) return result
  revalidatePath(`/app/leads/${leadId}`)
  return { ok: true, message: 'Written as a test. Nothing was sent.' }
}
