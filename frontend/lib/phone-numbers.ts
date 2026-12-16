import 'server-only'
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { phoneNumbers, workspaces } from '@/lib/db/schema'
import { normalizeNumber } from '@/lib/phone-number'

// A business has at most one open request or number. Only the product owner gives numbers; nothing here buys a real one.

type Answer = { ok: true } | { ok: false; error: string }

/** The request or number a business has now, if any. */
export async function numberOf(workspaceId: number) {
  const [row] = await db
    .select()
    .from(phoneNumbers)
    .where(and(eq(phoneNumbers.workspaceId, workspaceId), ne(phoneNumbers.status, 'released')))
  return row
}

/** Every request and number, for the owner dashboard: waiting requests first. */
export async function allNumbers() {
  return db
    .select({
      id: phoneNumbers.id,
      workspaceId: phoneNumbers.workspaceId,
      business: workspaces.name,
      number: phoneNumbers.number,
      status: phoneNumbers.status,
      provider: phoneNumbers.provider,
      requestedAt: phoneNumbers.requestedAt,
    })
    .from(phoneNumbers)
    .innerJoin(workspaces, eq(workspaces.id, phoneNumbers.workspaceId))
    .where(ne(phoneNumbers.status, 'released'))
    .orderBy(sql`(${phoneNumbers.status} = 'requested') desc`, desc(phoneNumbers.requestedAt), asc(phoneNumbers.id))
}

const isUnique = (error: unknown) => (error as { code?: string; cause?: { code?: string } })?.code === '23505' || (error as { cause?: { code?: string } })?.cause?.code === '23505'

export async function requestNumber(workspaceId: number, userId: string): Promise<Answer> {
  const [business] = await db.select({ deleting: workspaces.deletionRequestedAt }).from(workspaces).where(eq(workspaces.id, workspaceId))
  if (!business || business.deleting) return { ok: false, error: 'This business is being deleted.' }
  try {
    await db.insert(phoneNumbers).values({ workspaceId, status: 'requested', requestedBy: userId })
  } catch (error) {
    if (isUnique(error)) return { ok: false, error: 'You already have a number or a request.' }
    throw error
  }
  return { ok: true }
}

/** A business takes back a request that has not been answered. */
export async function cancelRequest(workspaceId: number): Promise<Answer> {
  const gone = await db
    .update(phoneNumbers)
    .set({ status: 'released', releasedAt: new Date() })
    .where(and(eq(phoneNumbers.workspaceId, workspaceId), eq(phoneNumbers.status, 'requested')))
    .returning({ id: phoneNumbers.id })
  return gone.length ? { ok: true } : { ok: false, error: 'There is no waiting request.' }
}

/** The owner gives a number to a business: it answers the request, or is given without one. */
export async function assignNumber(workspaceId: number, typed: string): Promise<Answer> {
  const number = normalizeNumber(typed)
  if (!number) return { ok: false, error: 'Type a whole phone number, like +91 98765 43210.' }
  try {
    return await db.transaction(async (tx) => {
      const [business] = await tx.select({ deleting: workspaces.deletionRequestedAt }).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update')
      if (!business) return { ok: false as const, error: 'That business no longer exists.' }
      if (business.deleting) return { ok: false as const, error: 'That business is being deleted.' }
      const [open] = await tx
        .select()
        .from(phoneNumbers)
        .where(and(eq(phoneNumbers.workspaceId, workspaceId), ne(phoneNumbers.status, 'released')))
      if (open && open.status !== 'requested') return { ok: false as const, error: 'That business already has a number. Release it first.' }
      if (open) await tx.update(phoneNumbers).set({ number, status: 'active', activatedAt: new Date() }).where(eq(phoneNumbers.id, open.id))
      else await tx.insert(phoneNumbers).values({ workspaceId, number, status: 'active', activatedAt: new Date() })
      return { ok: true as const }
    })
  } catch (error) {
    if (isUnique(error)) return { ok: false, error: 'That number is already given to a business.' }
    throw error
  }
}

const moves = {
  pause: { from: 'active', to: 'paused' },
  resume: { from: 'paused', to: 'active' },
  release: { from: null, to: 'released' },
} as const

/** Pause, resume or release a number. Released frees it for someone else. */
export async function moveNumber(id: number, move: keyof typeof moves): Promise<Answer> {
  const { from, to } = moves[move]
  const changed = await db
    .update(phoneNumbers)
    .set({ status: to, ...(to === 'released' && { releasedAt: new Date() }) })
    .where(and(eq(phoneNumbers.id, id), from ? eq(phoneNumbers.status, from) : ne(phoneNumbers.status, 'released')))
    .returning({ id: phoneNumbers.id })
  return changed.length ? { ok: true } : { ok: false, error: 'That number has changed. Reload the page.' }
}

export async function findNumber(number: string) {
  const [row] = await db
    .select()
    .from(phoneNumbers)
    .where(and(eq(phoneNumbers.number, number), ne(phoneNumbers.status, 'released')))
  return row
}

export const statusNames: Record<string, string> = { requested: 'Waiting for a number', active: 'Active', paused: 'Paused', released: 'Released' }
