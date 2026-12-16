'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { setResult } from '@/lib/call-results'
import { pool } from '@/lib/db'
import { addNote, addTask, editLead, setTaskDone } from '@/lib/lead-care'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

const switched: FormState = { ok: false, error: SWITCHED }
const value = (form: FormData, key: string) => String(form.get(key) ?? '')
const actorOf = (w: { id: number; userId: string; role: string }) => ({ workspaceId: w.id, userId: w.userId, role: w.role })

/** One action for everything done on a lead's page, named by the hidden "do" field. */
export async function leadCare(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const actor = actorOf(workspace)
  const leadId = Number(form.get('leadId'))
  const what = value(form, 'do')
  if (what !== 'done' && (!Number.isInteger(leadId) || leadId <= 0)) return { ok: false, error: 'Lead not found.' }
  const taskId = Number(form.get('taskId'))
  if (what === 'done' && (!Number.isInteger(taskId) || taskId <= 0)) return { ok: false, error: 'Follow-up not found.' }

  const result =
    what === 'edit'
      ? await editLead(pool, actor, leadId, {
          name: value(form, 'name'),
          phone: value(form, 'phone'),
          interest: value(form, 'interest'),
          budget: value(form, 'budget'),
          owner: value(form, 'owner'),
        })
      : what === 'note'
        ? await addNote(pool, actor, leadId, value(form, 'note'))
        : what === 'task'
          ? await addTask(pool, actor, leadId, value(form, 'title'), value(form, 'dueOn'))
          : what === 'done'
            ? await setTaskDone(pool, actor, taskId)
            : ({ ok: false, error: 'Unknown change.' } as const)
  if (!result.ok) return result
  revalidatePath('/app/leads')
  revalidatePath('/app/leads/[id]', 'page')
  revalidatePath('/app/follow-ups')
  return { ok: true, message: 'Saved' }
}

export async function saveCallResult(form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const id = Number(form.get('id'))
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Call not found.' }
  const result = await setResult(pool, workspace.id, id, value(form, 'result'))
  if (result.ok) revalidatePath('/app/calls')
  return result
}
