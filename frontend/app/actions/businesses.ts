'use server'

import { redirect } from 'next/navigation'
import { createBusiness } from '@/lib/businesses'
import { pool } from '@/lib/db'
import { chooseWorkspace, SWITCHED, workspaceFor } from '@/lib/workspace'
import type { FormState } from './workspace'

/** The new business belongs to the person. Like every form, it is refused if another tab switched business. */
export async function addBusiness(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  const made = await createBusiness(pool, workspace.userId, String(form.get('businessName') ?? ''))
  if (!made.ok) return made
  await chooseWorkspace(made.id)
  redirect('/app/business')
}
