'use server'

import { and, eq, isNull } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { db } from '@/lib/db'
import { payments, workspaces } from '@/lib/db/schema'
import { PLANS } from '@/lib/limits'
import { log } from '@/lib/log'
import { parseRupees, paymentMethods } from '@/lib/money'
import { productOwner } from '@/lib/product-owner'

// Every action checks the owner itself: a form can be sent by anyone, whatever page they were shown.

const refused: FormState = { ok: false, error: 'Only the product owner can do this.' }
const no = (error: string): FormState => ({ ok: false, error })
const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim()
const id = (form: FormData, key: string) => {
  const value = Number(field(form, key))
  return Number.isInteger(value) && value > 0 && value <= 2_147_483_647 ? value : null
}

function saved(message: string): FormState {
  revalidatePath('/admin', 'layout')
  return { ok: true, message }
}

export async function setPlan(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await productOwner())) return refused
  const business = id(form, 'business')
  const plan = field(form, 'plan')
  if (!business || !Object.hasOwn(PLANS, plan)) return no('Choose one of the plans.')
  const changed = await db.update(workspaces).set({ plan }).where(eq(workspaces.id, business)).returning({ id: workspaces.id })
  if (!changed.length) return no('That business no longer exists.')
  log('info', 'admin.plan_changed', { workspaceId: business, plan })
  return saved('Plan saved.')
}

export async function setBlocked(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await productOwner())) return refused
  const business = id(form, 'business')
  const block = field(form, 'blocked') === 'yes'
  if (!business) return no('That business no longer exists.')
  const changed = await db
    .update(workspaces)
    .set({ blockedAt: block ? new Date() : null })
    .where(eq(workspaces.id, business))
    .returning({ id: workspaces.id })
  if (!changed.length) return no('That business no longer exists.')
  log('info', block ? 'admin.business_blocked' : 'admin.business_unblocked', { workspaceId: business })
  return saved(block ? 'Blocked. New calls are refused.' : 'Unblocked.')
}

export async function recordPayment(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await productOwner())) return refused
  const business = id(form, 'business')
  const amountPaise = parseRupees(field(form, 'amount'))
  const paidOn = field(form, 'paidOn')
  const method = field(form, 'method')
  if (!business) return no('Choose a business.')
  if (!amountPaise) return no('Enter an amount in rupees, for example 1500.')
  // A real calendar date, and not one that has not happened yet anywhere.
  const when = new Date(`${paidOn}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || Number.isNaN(when.getTime()) || when.toISOString().slice(0, 10) !== paidOn || when.getTime() > Date.now() + 86_400_000)
    return no('Choose the date the money arrived.')
  if (!(paymentMethods as readonly string[]).includes(method)) return no('Choose how it was paid.')
  const [exists] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, business))
  if (!exists) return no('That business no longer exists.')
  await db.insert(payments).values({ workspaceId: business, amountPaise, paidOn, method, reference: field(form, 'reference').slice(0, 80) })
  log('info', 'admin.payment_recorded', { workspaceId: business })
  return saved('Payment saved.')
}

export async function cancelPayment(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await productOwner())) return refused
  const payment = id(form, 'payment')
  if (!payment) return no('That payment does not exist.')
  const changed = await db
    .update(payments)
    .set({ voidedAt: new Date() })
    .where(and(eq(payments.id, payment), isNull(payments.voidedAt)))
    .returning({ id: payments.id })
  if (!changed.length) return no('That payment is already cancelled.')
  log('info', 'admin.payment_cancelled', { paymentId: payment })
  return saved('Payment cancelled.')
}
