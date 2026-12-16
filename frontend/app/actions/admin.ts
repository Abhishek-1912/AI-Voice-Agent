'use server'

import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { db } from '@/lib/db'
import { payments, walletEntries, workspaces } from '@/lib/db/schema'
import { PLANS } from '@/lib/limits'
import { record } from '@/lib/activity'
import { log } from '@/lib/log'
import { assignNumber, moveNumber } from '@/lib/phone-numbers'
import { parsePrice, parseRupees, paymentMethods } from '@/lib/money'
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
  // The payment and the money it adds to the wallet are saved together or not at all.
  await db.transaction(async (tx) => {
    const [saved] = await tx
      .insert(payments)
      .values({ workspaceId: business, amountPaise, paidOn, method, reference: field(form, 'reference').slice(0, 80) })
      .returning({ id: payments.id })
    await tx.insert(walletEntries).values({ workspaceId: business, amountPaise, kind: 'payment', ref: String(saved.id) })
  })
  log('info', 'admin.payment_recorded', { workspaceId: business })
  return saved('Payment saved.')
}

export async function cancelPayment(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await productOwner())) return refused
  const payment = id(form, 'payment')
  if (!payment) return no('That payment does not exist.')
  const changed = await db.transaction(async (tx) => {
    const done = await tx
      .update(payments)
      .set({ voidedAt: new Date() })
      .where(and(eq(payments.id, payment), isNull(payments.voidedAt)))
      .returning({ id: payments.id, workspaceId: payments.workspaceId, amountPaise: payments.amountPaise })
    // The money comes back out of the wallet. If it was already spent, the balance can go below zero.
    for (const p of done)
      await tx.insert(walletEntries).values({ workspaceId: p.workspaceId, amountPaise: -p.amountPaise, kind: 'payment_cancelled', ref: String(p.id) })
    return done
  })
  if (!changed.length) return no('That payment is already cancelled.')
  log('info', 'admin.payment_cancelled', { paymentId: payment })
  return saved('Payment cancelled.')
}

export async function giveCredit(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await productOwner())) return refused
  const business = id(form, 'business')
  const amountPaise = parseRupees(field(form, 'amount'))
  if (!business) return no('Choose a business.')
  if (!amountPaise) return no('Enter an amount in rupees, for example 50.')
  const [exists] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, business))
  if (!exists) return no('That business no longer exists.')
  await db.insert(walletEntries).values({ workspaceId: business, amountPaise, kind: 'credit', ref: randomUUID(), note: field(form, 'note').slice(0, 80) })
  log('info', 'admin.credit_given', { workspaceId: business })
  return saved('Credit added.')
}

export async function setPrice(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await productOwner())) return refused
  const business = id(form, 'business')
  const price = parsePrice(field(form, 'price'))
  if (!business) return no('That business no longer exists.')
  if (!price.ok) return no('Enter the price of a minute in rupees, for example 6.50. Leave it empty for the standard price.')
  const changed = await db.update(workspaces).set({ pricePaisePerMinute: price.paise }).where(eq(workspaces.id, business)).returning({ id: workspaces.id })
  if (!changed.length) return no('That business no longer exists.')
  log('info', 'admin.price_changed', { workspaceId: business })
  return saved('Price saved.')
}

export async function giveNumber(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const business = id(form, 'business')
  if (!business) return no('Choose a business.')
  const done = await assignNumber(business, field(form, 'number'))
  if (!done.ok) return done
  await record(business, owner.id, 'Was given a phone number')
  log('info', 'admin.number_given', { workspaceId: business })
  revalidatePath('/app/numbers')
  return saved('Number saved.')
}

export async function changeNumber(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await productOwner())) return refused
  const number = id(form, 'number')
  const move = field(form, 'move')
  if (!number || (move !== 'pause' && move !== 'resume' && move !== 'release')) return no('Choose pause, resume or release.')
  const done = await moveNumber(number, move)
  if (!done.ok) return done
  log('info', 'admin.number_changed', { numberId: number, move })
  revalidatePath('/app/numbers')
  return saved(move === 'release' ? 'Number released.' : 'Saved.')
}
