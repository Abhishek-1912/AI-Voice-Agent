'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { record } from '@/lib/activity'
import { deleteItem, listItems, saveItem } from '@/lib/agents/knowledge'
import { pool } from '@/lib/db'
import { log } from '@/lib/log'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const field = (form: FormData, key: string) => String(form.get(key) ?? '').replaceAll('\r\n', '\n').trim()

/** Adds, changes or deletes one item of the library, as the form's `do` says. */
export async function knowledgeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  const actor = { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role }
  const what = field(form, 'do')
  const id = what === 'new' ? undefined : Number(form.get('id')) || 0
  try {
    // A deleted item's title has to be read while it is still there.
    const title = what === 'delete' ? ((await listItems(pool, workspace.id)).find((item) => item.id === id)?.title ?? '') : field(form, 'title')
    const result =
      what === 'delete'
        ? await deleteItem(pool, actor, id!)
        : await saveItem(pool, actor, { id, kind: field(form, 'kind'), title: field(form, 'title'), content: field(form, 'content') })
    if (!result.ok) return result
    await record(workspace.id, workspace.userId, `${what === 'delete' ? 'Deleted' : what === 'new' ? 'Added' : 'Changed'} knowledge`, title)
  } catch (error) {
    log('error', 'knowledge.change_failed', { error })
    return { ok: false, error: 'Could not save. Try again.' }
  }
  revalidatePath('/app/knowledge')
  revalidatePath('/app/agents', 'layout')
  return { ok: true, message: what === 'delete' ? 'Deleted.' : 'Saved. Publish an employee again to use a change.' }
}
