'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { record } from '@/lib/activity'
import { pool } from '@/lib/db'
import { addNumber, remove } from '@/lib/suppression'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

export async function addSuppression(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  const result = await addNumber(pool, { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role }, String(form.get('phone') ?? ''), String(form.get('reason') ?? ''))
  if (!result.ok) return result
  await record(workspace.id, workspace.userId, 'Added a number to Do Not Call')
  revalidatePath('/app/do-not-call')
  revalidatePath('/app/leads')
  return { ok: true, message: 'Added. It will not be called.' }
}

export async function removeSuppression(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  const id = String(form.get('id') ?? '')
  if (!/^\d{1,18}$/.test(id)) return { ok: false, error: 'That number is not on your list.' }
  const result = await remove(pool, { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role }, id, String(form.get('reason') ?? ''))
  if (!result.ok) return result
  await record(workspace.id, workspace.userId, 'Took a number off Do Not Call')
  revalidatePath('/app/do-not-call')
  revalidatePath('/app/leads')
  return { ok: true, message: 'Taken off the list' }
}
