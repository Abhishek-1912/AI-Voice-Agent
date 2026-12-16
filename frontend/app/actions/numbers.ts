'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { record } from '@/lib/activity'
import { can } from '@/lib/permissions'
import { cancelRequest, requestNumber } from '@/lib/phone-numbers'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const forbidden: FormState = { ok: false, error: 'Only an owner or admin can do this.' }

export async function askForNumber(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  if (!can(workspace.role, 'business.edit')) return forbidden
  const done = await requestNumber(workspace.id, workspace.userId)
  if (!done.ok) return done
  await record(workspace.id, workspace.userId, 'Asked for a phone number')
  revalidatePath('/app/numbers')
  return { ok: true, message: 'We have your request.' }
}

export async function withdrawNumberRequest(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  if (!can(workspace.role, 'business.edit')) return forbidden
  const done = await cancelRequest(workspace.id)
  if (!done.ok) return done
  await record(workspace.id, workspace.userId, 'Took back the request for a phone number')
  revalidatePath('/app/numbers')
  return { ok: true, message: 'Request cancelled.' }
}
