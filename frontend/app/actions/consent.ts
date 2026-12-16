'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { record } from '@/lib/activity'
import { setConsent } from '@/lib/consent'
import { pool } from '@/lib/db'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

export async function saveConsent(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  const leadId = Number(form.get('leadId'))
  const status = form.get('status') === 'granted' ? 'granted' : form.get('status') === 'withdrawn' ? 'withdrawn' : null
  if (!Number.isInteger(leadId) || leadId <= 0 || !status) return { ok: false, error: 'Choose what happened.' }
  const value = (key: string) => String(form.get(key) ?? '')
  const result = await setConsent(
    pool,
    { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role },
    leadId,
    status,
    { method: value('consentMethod'), wording: value('consentWording'), obtainedOn: value('consentDate') },
    'consent_screen',
  )
  if (!result.ok) return result
  // No names or numbers in the activity record.
  await record(workspace.id, workspace.userId, status === 'granted' ? 'Recorded consent for a lead' : 'Recorded a withdrawal of consent')
  revalidatePath('/app/leads')
  revalidatePath(`/app/leads/${leadId}/consent`)
  return { ok: true, message: 'Saved' }
}
