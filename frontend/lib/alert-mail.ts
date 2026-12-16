// Tells the owners that a call booked an appointment or found a qualified lead. No words from the call go into the email.
import { and, eq } from 'drizzle-orm'
import { db, pool } from '@/lib/db'
import { appointments, calls, workspaces } from '@/lib/db/schema'
import { JobError, type Job } from '@/lib/jobs'
import { sendMail } from '@/lib/mailer'

const when = (date: Date) => date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

export async function alertMail(job: Job) {
  const [call] = await db.select().from(calls).where(and(eq(calls.id, job.callId), eq(calls.workspaceId, job.workspaceId)))
  if (!call) return
  const [business] = await db.select().from(workspaces).where(eq(workspaces.id, job.workspaceId))
  if (!business?.emailAlerts || business.deletionRequestedAt) return
  const [booked] = await db
    .select({ startsAt: appointments.startsAt })
    .from(appointments)
    .where(and(eq(appointments.workspaceId, job.workspaceId), eq(appointments.sessionId, call.sessionId!)))
  if (!booked && !call.qualified) return

  const { rows: owners } = await pool.query<{ email: string }>(
    `select u.email from memberships m join "user" u on u.id = m.user_id where m.workspace_id = $1 and m.role = 'owner'`,
    [job.workspaceId],
  )
  const site = process.env.BETTER_AUTH_URL
  const text = [
    ...(call.isTest ? ['TEST MODE: this was a browser test call. No phone rang.', ''] : []),
    booked ? 'A caller booked an appointment.' : 'A caller answered all your required questions.',
    '',
    `AI employee: ${call.agent}`,
    `Call started: ${when(call.startedAt)}`,
    ...(booked ? [`Appointment: ${when(booked.startsAt)}`] : []),
    ...(booked && call.qualified ? ['This caller is also a qualified lead.'] : []),
    ...(call.leadId ? [`Contact: ${call.contact}, ${call.phone}`] : []),
    '',
    `See it: ${site}/app/${booked ? 'appointments' : 'calls'}`,
    `To stop these emails: ${site}/app/business`,
  ].join('\n')
  const subject = `New ${booked ? 'appointment' : 'qualified lead'}: ${business.name}`
  let sent = 0
  for (const { email } of owners) if (await sendMail({ to: email, subject, text }).catch(() => false)) sent++
  if (owners.length && !sent) throw new JobError('the email could not be sent')
}
