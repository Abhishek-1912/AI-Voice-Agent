'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { connect, disconnect, ours, syncNew } from '@/lib/crm'
import { pool } from '@/lib/db'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const switched: FormState = { ok: false, error: SWITCHED }
const actorOf = (w: { id: number; userId: string; role: string }) => ({ workspaceId: w.id, userId: w.userId, role: w.role })

/** Connect, send or disconnect, named by the hidden "do" field. */
export async function crmAction(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const actor = actorOf(workspace)
  const what = String(form.get('do') ?? '')
  let message = 'Saved'
  if (what === 'connect') {
    const map = Object.fromEntries(ours.map((key) => [key, String(form.get(`field-${key}`) ?? '')]))
    const result = await connect(pool, actor, { provider: String(form.get('provider') ?? ''), map })
    if (!result.ok) return result
  } else if (what === 'disconnect') {
    const result = await disconnect(pool, actor)
    if (!result.ok) return result
    message = 'Disconnected'
  } else if (what === 'sync') {
    const result = await syncNew(pool, actor)
    if (!result.ok) return result
    message = result.added ? `${result.added} written as tests. Nothing was sent.` : 'Nothing new to write.'
  } else return { ok: false, error: 'Unknown action.' }
  revalidatePath('/app/crm')
  return { ok: true, message }
}
