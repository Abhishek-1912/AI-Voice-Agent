'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { FormState } from '@/app/actions/workspace'
import { auth } from '@/lib/auth'
import { acceptInvitation, invite, removeMember, revokeInvitation, setRole } from '@/lib/team'
import { chooseWorkspace, requireWorkspace, SWITCHED, workspaceFor } from '@/lib/workspace'

const field = (form: FormData, key: string) => String(form.get(key) ?? '')

async function act(form: FormData, work: (actor: Awaited<ReturnType<typeof requireWorkspace>>) => ReturnType<typeof invite>): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  const result = await work(workspace)
  revalidatePath('/app/team')
  return result
}

export async function inviteMember(_prev: FormState, form: FormData) {
  return act(form, (actor) => invite(actor, field(form, 'email'), field(form, 'role')))
}

export async function cancelInvitation(_prev: FormState, form: FormData) {
  return act(form, (actor) => revokeInvitation(actor, Number(field(form, 'invitationId'))))
}

export async function changeRole(_prev: FormState, form: FormData) {
  return act(form, (actor) => setRole(actor, field(form, 'userId'), field(form, 'role')))
}

export async function removeFromTeam(_prev: FormState, form: FormData) {
  return act(form, (actor) => removeMember(actor, field(form, 'userId')))
}

export async function switchOrganization(form: FormData) {
  const { organizations } = await requireWorkspace()
  const id = Number(field(form, 'workspaceId'))
  if (organizations.some((o) => o.id === id)) await chooseWorkspace(id)
  redirect('/app')
}

export async function joinTeam(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login')
  const workspaceId = await acceptInvitation(field(form, 'token'), session.user)
  if (!workspaceId) return { ok: false, error: 'This invitation is no longer valid.' }
  await chooseWorkspace(workspaceId)
  redirect('/app')
}
