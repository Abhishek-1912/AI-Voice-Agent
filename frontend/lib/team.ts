import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import { record } from '@/lib/activity'
import { db } from '@/lib/db'
import { invitations, memberships, workspaces } from '@/lib/db/schema'
import { sendMail } from '@/lib/mailer'
import { can, mayManage, roles, type Role } from '@/lib/permissions'

const DAYS_VALID = 7
const MAX_OPEN = 20
const NOT_ALLOWED = 'You are not allowed to do that.'
// Invitation emails in 24 hours, so nobody can use them to flood a person or to send spam in our name.
const DAILY_PER_BUSINESS = 20
const DAILY_PER_SENDER = 20
const DAILY_PER_ADDRESS = 3

export type Actor = { id: number; userId: string; role: Role; name: string }
type Result = { ok: true; message?: string } | { ok: false; error: string }

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const isRole = (value: string): value is Role => (roles as readonly string[]).includes(value)
const open = () => and(isNull(invitations.acceptedAt), gt(invitations.expiresAt, sql`now()`))
/** Whether someone with this role may have an invitation for that role waiting. */
const maySend = (sender: string, role: string) => can(sender, 'team.manage') && mayManage(sender, role)
/** The membership of the person who sent an invitation. An invitation from nobody, or someone who left, has none. */
const theSender = () => and(eq(memberships.workspaceId, invitations.workspaceId), eq(memberships.userId, invitations.invitedBy))

export async function listMembers(workspaceId: number) {
  const { rows } = await db.execute<{ userId: string; name: string; email: string; role: Role }>(sql`
    select m.user_id as "userId", u.name, u.email, m.role
    from memberships m join "user" u on u.id = m.user_id
    where m.workspace_id = ${workspaceId}
    order by m.created_at, u.email`)
  return rows
}

export function listInvitations(workspaceId: number) {
  return db
    .select({ id: invitations.id, email: invitations.email, role: invitations.role })
    .from(invitations)
    .where(and(eq(invitations.workspaceId, workspaceId), open()))
    .orderBy(asc(invitations.createdAt))
}

/** Counts one invitation email, if the limits allow it. Counted before sending, so parallel requests cannot pass. */
async function mayEmail(actor: Actor, email: string) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7302)`)
    await tx.execute(sql`delete from invitation_sends where sent_at < now() - interval '24 hours'`)
    const recipient = hash(email)
    const {
      rows: [sent],
    } = await tx.execute<{ business: number; sender: number; address: number }>(sql`
      select count(*) filter (where workspace_id = ${actor.id})::int as business,
        count(*) filter (where sender_id = ${actor.userId})::int as sender,
        count(*) filter (where recipient_hash = ${recipient})::int as address
      from invitation_sends`)
    if (sent.business >= DAILY_PER_BUSINESS || sent.sender >= DAILY_PER_SENDER || sent.address >= DAILY_PER_ADDRESS) return false
    await tx.execute(sql`insert into invitation_sends (workspace_id, sender_id, recipient_hash) values (${actor.id}, ${actor.userId}, ${recipient})`)
    return true
  })
}

/**
 * The name goes into an email from us, so mail programs must not turn any of it into a link. Addresses with a
 * scheme are removed; a space after each inner dot breaks the rest and leaves names such as "Dr.Reddy" readable.
 */
const withoutLinks = (name: string) =>
  name
    .replace(/\S*(:\/\/|www\.)\S*/gi, '')
    .replace(/(?<=[\p{L}\p{N}])\.(?=[\p{L}\p{N}])/gu, '. ')
    .replace(/\s+/g, ' ')
    .trim() || 'a business'

export async function invite(actor: Actor, address: string, role: string): Promise<Result> {
  if (!isRole(role) || !can(actor.role, 'team.manage') || !mayManage(actor.role, role)) return { ok: false, error: NOT_ALLOWED }
  const email = address.trim().toLowerCase()
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' }
  if ((await listMembers(actor.id)).some((m) => m.email.toLowerCase() === email)) return { ok: false, error: 'This person is already in your team.' }

  if (!(await mayEmail(actor, email))) return { ok: false, error: 'Too many invitations were sent today. Try again tomorrow.' }

  const token = randomBytes(32).toString('base64url')
  const [suspended] = await db.select({ at: workspaces.blockedAt }).from(workspaces).where(eq(workspaces.id, actor.id))
  if (suspended?.at) return { ok: false, error: 'Invitations are paused for your business. Please contact support.' }
  const tooMany = await db.transaction(async (tx) => {
    // A new invitation to the same address replaces the old one.
    await tx.delete(invitations).where(and(eq(invitations.workspaceId, actor.id), eq(invitations.email, email), isNull(invitations.acceptedAt)))
    const waiting = await tx.select({ id: invitations.id }).from(invitations).where(and(eq(invitations.workspaceId, actor.id), open()))
    if (waiting.length >= MAX_OPEN) return true
    await tx.insert(invitations).values({
      workspaceId: actor.id,
      email,
      role,
      tokenHash: hash(token),
      invitedBy: actor.userId,
      expiresAt: new Date(Date.now() + DAYS_VALID * 24 * 3600_000),
    })
    return false
  })
  if (tooMany) return { ok: false, error: `You have ${MAX_OPEN} invitations waiting. Cancel some first.` }

  const sent = await sendMail({
      to: email,
      subject: 'You are invited to a team on UpliftCalls',
      text: `You are invited to join "${withoutLinks(actor.name)}" as ${role}. Open this link within ${DAYS_VALID} days:\n\n${process.env.BETTER_AUTH_URL}/invite/${token}\n\nIf you did not expect this, ignore this email.`,
    }).catch(() => false)
  if (!sent) {
    await db.delete(invitations).where(eq(invitations.tokenHash, hash(token)))
    return { ok: false, error: 'The invitation email could not be sent. Try again.' }
  }
  await record(actor.id, actor.userId, 'Invited someone', `${email} as ${role}`)
  return { ok: true, message: `Invitation sent to ${email}.` }
}

export async function revokeInvitation(actor: Actor, invitationId: number): Promise<Result> {
  const mine = and(eq(invitations.id, invitationId), eq(invitations.workspaceId, actor.id), isNull(invitations.acceptedAt))
  const [found] = Number.isInteger(invitationId) ? await db.select({ role: invitations.role, email: invitations.email }).from(invitations).where(mine) : []
  if (!found || !can(actor.role, 'team.manage') || !mayManage(actor.role, found.role)) return { ok: false, error: NOT_ALLOWED }
  await db.delete(invitations).where(mine)
  await record(actor.id, actor.userId, 'Cancelled an invitation', `${found.email} as ${found.role}`)
  return { ok: true, message: 'Invitation cancelled.' }
}

/** Changes one member's role (or removes them, with null). A business always keeps an owner. */
async function changeMember(actor: Actor, userId: string, role: Role | null): Promise<Result> {
  let same = false
  const result = await db.transaction(async (tx): Promise<Result> => {
    const team = await tx.select().from(memberships).where(eq(memberships.workspaceId, actor.id)).for('update')
    // The actor's role is read again inside the lock: it may just have changed.
    const me = team.find((m) => m.userId === actor.userId)
    const target = team.find((m) => m.userId === userId)
    const allowed =
      me && target && (role === null ? can(me.role, 'team.manage') && mayManage(me.role, target.role) : can(me.role, 'roles.change'))
    if (!allowed) return { ok: false, error: NOT_ALLOWED }
    if (target.role === 'owner' && role !== 'owner' && team.filter((m) => m.role === 'owner').length === 1)
      return { ok: false, error: 'A business needs at least one owner.' }
    same = target.role === role
    const theirs = and(eq(memberships.workspaceId, actor.id), eq(memberships.userId, userId))
    if (role === null) await tx.delete(memberships).where(theirs)
    else await tx.update(memberships).set({ role }).where(theirs)
    // What they sent stays only if they could still send it.
    const sent = await tx
      .select({ id: invitations.id, role: invitations.role })
      .from(invitations)
      .where(and(eq(invitations.workspaceId, actor.id), eq(invitations.invitedBy, userId), isNull(invitations.acceptedAt)))
    const stale = sent.filter((i) => role === null || !maySend(role, i.role)).map((i) => i.id)
    if (stale.length) await tx.delete(invitations).where(inArray(invitations.id, stale))
    return { ok: true, message: role === null ? 'Removed.' : 'Role changed.' }
  })
  if (result.ok && !same) {
    const { rows } = await db.execute<{ email: string }>(sql`select email from "user" where id = ${userId}`)
    const email = rows[0]?.email ?? ''
    await record(actor.id, actor.userId, role === null ? 'Removed someone' : 'Changed a role', role === null ? email : `${email} to ${role}`)
  }
  return result
}

export const removeMember = (actor: Actor, userId: string) => changeMember(actor, userId, null)

export async function setRole(actor: Actor, userId: string, role: string): Promise<Result> {
  return isRole(role) ? changeMember(actor, userId, role) : { ok: false, error: NOT_ALLOWED }
}

export async function findInvitation(token: string) {
  const [found] = await db
    .select({ email: invitations.email, role: invitations.role, business: workspaces.name, sender: memberships.role })
    .from(invitations)
    .innerJoin(workspaces, eq(workspaces.id, invitations.workspaceId))
    .innerJoin(memberships, theSender())
    .where(and(eq(invitations.tokenHash, hash(token)), open()))
  return found && maySend(found.sender, found.role) ? found : undefined
}

/** Makes the signed-in person a member, if the invitation was sent to their confirmed email. Works once. */
export async function acceptInvitation(token: string, user: { id: string; email: string; emailVerified: boolean }) {
  const joined = await db.transaction(async (tx) => {
    const wanted = and(eq(invitations.tokenHash, hash(token)), open())
    // The sender's membership is locked first, the same order as a role change, so the two cannot deadlock.
    const [sender] = await tx.select({ role: memberships.role }).from(memberships).innerJoin(invitations, theSender()).where(wanted).for('share', { of: memberships })
    const [found] = await tx.select().from(invitations).where(wanted).for('update')
    if (!sender || !found || !maySend(sender.role, found.role) || !user.emailVerified || found.email !== user.email.toLowerCase()) return null
    await tx.insert(memberships).values({ workspaceId: found.workspaceId, userId: user.id, role: found.role }).onConflictDoNothing()
    await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, found.id))
    return { workspaceId: found.workspaceId, role: found.role }
  })
  if (!joined) return null
  await record(joined.workspaceId, user.id, 'Joined the team', `${user.email.toLowerCase()} as ${joined.role}`)
  return joined.workspaceId
}
