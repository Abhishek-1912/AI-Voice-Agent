// Tells a team member that a caller is waiting for a call back. No words from the call go into the email.
import { and, eq } from 'drizzle-orm'
import { db, pool } from '@/lib/db'
import { agentVersions, aiCallers, calls, workspaces } from '@/lib/db/schema'
import { JobError, type Job } from '@/lib/jobs'
import { sendMail } from '@/lib/mailer'

export async function handoffMail(job: Job) {
  const [call] = await db.select().from(calls).where(and(eq(calls.id, job.callId), eq(calls.workspaceId, job.workspaceId)))
  if (!call?.handoffReason) return
  const [business] = await db.select().from(workspaces).where(eq(workspaces.id, job.workspaceId))
  if (!business || business.deletionRequestedAt) return

  // Who the version that took the call names; a draft test call has only the draft.
  const [version] = call.agentVersionId
    ? await db.select({ config: agentVersions.config }).from(agentVersions).where(eq(agentVersions.id, call.agentVersionId))
    : []
  const [agent] = version || !call.aiCallerId ? [] : await db.select({ config: aiCallers.draft }).from(aiCallers).where(eq(aiCallers.id, call.aiCallerId))
  const chosen = (version ?? agent)?.config.handoff.notifyUserId

  const { rows: team } = await pool.query<{ id: string; email: string; role: string }>(
    `select u.id, u.email, m.role from memberships m join "user" u on u.id = m.user_id where m.workspace_id = $1`,
    [job.workspaceId],
  )
  // The chosen person while they are in the team, else the owners.
  const to = team.some((m) => m.id === chosen) ? team.filter((m) => m.id === chosen) : team.filter((m) => m.role === 'owner')
  const when = call.startedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
  const text = [
    ...(call.isTest ? ['TEST MODE: this was a browser test call. No phone rang.', ''] : []),
    'A caller is waiting for someone to call them back.',
    '',
    `AI employee: ${call.agent}`,
    `Call started: ${when}`,
    `Reason: ${call.handoffReason}`,
    ...(call.leadId ? [`Contact: ${call.contact}, ${call.phone}`] : []),
    '',
    `See the call: ${process.env.BETTER_AUTH_URL}/app/calls`,
  ].join('\n')
  let sent = 0
  for (const { email } of to) if (await sendMail({ to: email, subject: `Call back requested: ${business.name}`, text }).catch(() => false)) sent++
  if (to.length && !sent) throw new JobError('the email could not be sent')
}
