'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { FormState } from '@/app/actions/workspace'
import { deleteAccount } from '@/lib/account'
import { record } from '@/lib/activity'
import { auth } from '@/lib/auth'
import { cancelDeletion, requestDeletion } from '@/lib/business-deletion'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const field = (form: FormData, key: string) => String(form.get(key) ?? '')

async function signedIn() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')
  return session.user
}

export async function deleteBusiness(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  const result = await requestDeletion(workspace, field(form, 'confirmName'))
  if (!result.ok) return result
  await record(workspace.id, workspace.userId, 'Asked to delete the business')
  redirect('/account')
}

export async function keepBusiness(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await signedIn()
  const workspaceId = Number(field(form, 'workspaceId'))
  const result = await cancelDeletion(user.id, workspaceId)
  if (!result.ok) return result
  await record(workspaceId, user.id, 'Stopped the deletion of the business')
  redirect('/account')
}

export async function removeAccount(_prev: FormState, form: FormData): Promise<FormState> {
  const result = await deleteAccount(await signedIn(), field(form, 'password'))
  if (!result.ok) return result
  redirect('/')
}
