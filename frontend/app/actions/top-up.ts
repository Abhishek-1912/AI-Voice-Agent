'use server'

import { redirect } from 'next/navigation'
import type { FormState } from '@/app/actions/workspace'
import { MAX_TOP_UP_PAISE, MIN_TOP_UP_PAISE, paymentLink, payments } from '@/lib/gateway'
import { parseRupees } from '@/lib/money'
import { can } from '@/lib/permissions'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

export async function addMoney(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  if (!can(workspace.role, 'billing.view')) return { ok: false, error: 'Only an owner or admin can add money.' }
  if (!payments()) return { ok: false, error: 'Online payment is not switched on.' }
  const paise = parseRupees(String(form.get('amount') ?? '').trim())
  if (!paise || paise < MIN_TOP_UP_PAISE || paise > MAX_TOP_UP_PAISE) return { ok: false, error: 'Enter an amount from ₹100 to ₹1,00,000.' }
  const link = await paymentLink(workspace.id, workspace.userId, paise)
  if (!link.ok) return link
  redirect(link.url)
}
