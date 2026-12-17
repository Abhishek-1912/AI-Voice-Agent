'use server'

import { randomUUID } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { db } from '@/lib/db'
import { payments, walletEntries, workspaces } from '@/lib/db/schema'
import { PLANS } from '@/lib/limits'
import { record } from '@/lib/activity'
import { audit } from '@/lib/platform-audit'
import { storedSettings } from '@/lib/platform-settings'
import { settingFields } from '@/lib/setting-fields'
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

const NEEDS_REASON = 'Write why, in a few words.'
const reasonOf = (form: FormData) => field(form, 'reason').slice(0, 200)

function saved(message: string): FormState {
  revalidatePath('/admin', 'layout')
  return { ok: true, message }
}

export async function setPlan(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const reason = reasonOf(form)
  const business = id(form, 'business')
  const plan = field(form, 'plan')
  if (!business || !Object.hasOwn(PLANS, plan)) return no('Choose one of the plans.')
  if (!reason) return no(NEEDS_REASON)
  const changed = await db.transaction(async (tx) => {
    const [before] = await tx.select({ plan: workspaces.plan }).from(workspaces).where(eq(workspaces.id, business)).for('update')
    if (!before) return false
    await tx.update(workspaces).set({ plan }).where(eq(workspaces.id, business))
    await audit(tx, owner, { action: 'business.plan_changed', workspaceId: business, before, after: { plan }, reason })
    return true
  })
  if (!changed) return no('That business no longer exists.')
  log('info', 'admin.plan_changed', { workspaceId: business, plan })
  return saved('Plan saved.')
}

export async function setBlocked(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const business = id(form, 'business')
  const block = field(form, 'blocked') === 'yes'
  const reason = reasonOf(form)
  if (!business) return no('That business no longer exists.')
  if (!reason) return no(NEEDS_REASON)
  const changed = await db.transaction(async (tx) => {
    const done = await tx
      .update(workspaces)
      .set({ blockedAt: block ? new Date() : null, blockedReason: block ? reason : '' })
      .where(eq(workspaces.id, business))
      .returning({ id: workspaces.id })
    if (done.length) await audit(tx, owner, { action: block ? 'business.suspended' : 'business.reactivated', workspaceId: business, reason })
    return done.length > 0
  })
  if (!changed) return no('That business no longer exists.')
  log('info', block ? 'admin.business_blocked' : 'admin.business_unblocked', { workspaceId: business })
  return saved(block ? 'Suspended.' : 'Reactivated.')
}

export async function recordPayment(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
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
    const reason = reasonOf(form) || field(form, 'reference').slice(0, 80) || `Paid by ${method}`
    await audit(tx, owner, { action: 'payment.recorded', workspaceId: business, after: { amountPaise, paidOn, method }, reason })
  })
  log('info', 'admin.payment_recorded', { workspaceId: business })
  return saved('Payment saved.')
}

export async function cancelPayment(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const payment = id(form, 'payment')
  const reason = reasonOf(form)
  if (!payment) return no('That payment does not exist.')
  if (!reason) return no(NEEDS_REASON)
  const changed = await db.transaction(async (tx) => {
    const done = await tx
      .update(payments)
      .set({ voidedAt: new Date() })
      .where(and(eq(payments.id, payment), isNull(payments.voidedAt)))
      .returning({ id: payments.id, workspaceId: payments.workspaceId, amountPaise: payments.amountPaise })
    // The money comes back out of the wallet. If it was already spent, the balance can go below zero.
    for (const p of done) {
      await tx.insert(walletEntries).values({ workspaceId: p.workspaceId, amountPaise: -p.amountPaise, kind: 'payment_cancelled', ref: String(p.id) })
      await audit(tx, owner, { action: 'payment.cancelled', workspaceId: p.workspaceId, before: { amountPaise: p.amountPaise }, reason })
    }
    return done
  })
  if (!changed.length) return no('That payment is already cancelled.')
  log('info', 'admin.payment_cancelled', { paymentId: payment })
  return saved('Payment cancelled.')
}

export async function giveCredit(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const business = id(form, 'business')
  const amountPaise = parseRupees(field(form, 'amount'))
  const reason = reasonOf(form)
  if (!business) return no('Choose a business.')
  if (!amountPaise) return no('Enter an amount in rupees, for example 50.')
  if (!reason) return no(NEEDS_REASON)
  const [exists] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, business))
  if (!exists) return no('That business no longer exists.')
  await db.transaction(async (tx) => {
    await tx.insert(walletEntries).values({ workspaceId: business, amountPaise, kind: 'credit', ref: randomUUID(), note: reason.slice(0, 80) })
    await audit(tx, owner, { action: 'wallet.credit_given', workspaceId: business, after: { amountPaise }, reason })
  })
  log('info', 'admin.credit_given', { workspaceId: business })
  return saved('Credit added.')
}

export async function setPrice(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const business = id(form, 'business')
  const price = parsePrice(field(form, 'price'))
  const reason = reasonOf(form)
  if (!business) return no('That business no longer exists.')
  if (!price.ok) return no('Enter the price of a minute in rupees, for example 6.50. Leave it empty for the standard price.')
  if (!reason) return no(NEEDS_REASON)
  const changed = await db.transaction(async (tx) => {
    const [before] = await tx.select({ paise: workspaces.pricePaisePerMinute }).from(workspaces).where(eq(workspaces.id, business)).for('update')
    if (!before) return false
    await tx.update(workspaces).set({ pricePaisePerMinute: price.paise }).where(eq(workspaces.id, business))
    await audit(tx, owner, { action: 'business.price_changed', workspaceId: business, before, after: { paise: price.paise }, reason })
    return true
  })
  if (!changed) return no('That business no longer exists.')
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
  await audit(db, owner, { action: 'number.given', workspaceId: business, reason: reasonOf(form) || 'Number assigned' })
  log('info', 'admin.number_given', { workspaceId: business })
  revalidatePath('/app/numbers')
  return saved('Number saved.')
}

export async function changeNumber(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const number = id(form, 'number')
  const move = field(form, 'move')
  if (!number || (move !== 'pause' && move !== 'resume' && move !== 'release')) return no('Choose pause, resume or release.')
  const done = await moveNumber(number, move)
  if (!done.ok) return done
  await audit(db, owner, { action: `number.${move}`, after: { numberId: number }, reason: reasonOf(form) || `Number ${move}` })
  log('info', 'admin.number_changed', { numberId: number, move })
  revalidatePath('/app/numbers')
  return saved(move === 'release' ? 'Number released.' : 'Saved.')
}

export async function setUserDisabled(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const user = field(form, 'user')
  const disable = field(form, 'disabled') === 'yes'
  const reason = reasonOf(form)
  if (user === owner.id) return no('You cannot disable your own account.')
  if (!reason) return no(NEEDS_REASON)
  const changed = await db.transaction(async (tx) => {
    const { rowCount } = await tx.execute(sql`update "user" set "disabledAt" = ${disable ? sql`now()` : sql`null`} where id = ${user}`)
    if (!rowCount) return false
    if (disable) await tx.execute(sql`delete from session where "userId" = ${user}`)
    await audit(tx, owner, { action: disable ? 'user.disabled' : 'user.enabled', after: { userId: user }, reason })
    return true
  })
  if (!changed) return no('That person no longer exists.')
  return saved(disable ? 'Disabled and signed out.' : 'Enabled.')
}

export async function saveSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const owner = await productOwner()
  if (!owner) return refused
  const reason = reasonOf(form)
  if (!reason) return no(NEEDS_REASON)
  const chosen: Record<string, number> = {}
  for (const f of settingFields) {
    const typed = field(form, f.name)
    if (!typed) continue
    const found = (f.money ? /^\d{1,7}(\.\d{1,2})?$/ : /^\d{1,7}$/).test(typed)
    const value = Math.round(Number(typed) * (f.money ? 100 : 1))
    if (!found || value > f.max) return no(`Check “${f.label}”.`)
    chosen[f.key] = value
  }
  const before = await storedSettings()
  await db.transaction(async (tx) => {
    await tx.execute(sql`delete from platform_settings`)
    for (const [key, value] of Object.entries(chosen)) await tx.execute(sql`insert into platform_settings (key, value) values (${key}, ${value})`)
    await audit(tx, owner, { action: 'settings.changed', before, after: chosen, reason })
  })
  return saved('Settings saved.')
}
