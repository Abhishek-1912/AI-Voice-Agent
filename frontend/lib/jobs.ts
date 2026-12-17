// The background job queue, kept in PostgreSQL. Every website process takes jobs from it; a job is run by one
// of them at a time, tried again when it fails, and picked up again if the process running it dies.
import { sql } from 'drizzle-orm'
import { alertMail } from '@/lib/alert-mail'
import { runAutomations } from '@/lib/automations'
import { advance } from '@/lib/campaigns'
import { db, pool } from '@/lib/db'
import { handoffMail } from '@/lib/handoff-mail'
import { log } from '@/lib/log'
import { giveUpLowBalance, lowBalanceMail } from '@/lib/low-balance-mail'
import { sendOutgoing } from '@/lib/outgoing'
import { giveUpPostCall, postCall } from '@/lib/post-call'

export type Job = { id: number; kind: string; workspaceId: number; callId: number; payload: Record<string, unknown>; attempts: number; abandoned: boolean }

const handlers: Record<string, { run: (job: Job) => Promise<void>; giveUp: (job: Job) => Promise<void> }> = {
  post_call: { run: postCall, giveUp: giveUpPostCall },
  // The booking and the lead stay on the screens, so a lost email leaves nothing to tidy up.
  alert_mail: { run: alertMail, giveUp: async () => {} },
  // The request stays on the call, so there is nothing to tidy up when the email cannot be sent.
  handoff_mail: { run: handoffMail, giveUp: async () => {} },
  // Given up on: the next call that finds the balance low tries again.
  low_balance_mail: { run: lowBalanceMail, giveUp: giveUpLowBalance },
}

const setting = (name: string, fallback: number) => Number(process.env[name]) || fallback

/** The next job that is due. Businesses with nothing running go first, so one cannot hold up the others. */
async function claim(): Promise<Job | undefined> {
  // "materialized" makes the database pick the one job once. Left to itself it may pick again for every row.
  const { rows } = await db.execute<Job>(sql`
    with due as materialized (
      select j.id, j.status from jobs j
      where (j.status = 'queued' and j.run_after <= now()) or (j.status = 'running' and j.locked_at < now() - interval '3 minutes')
      order by (select count(*) from jobs r where r.workspace_id = j.workspace_id and r.status = 'running'), j.run_after, j.id
      for update skip locked limit 1)
    update jobs set status = 'running', attempts = attempts + 1, locked_at = now()
    from due
    where jobs.id = due.id
    returning jobs.id, kind, workspace_id as "workspaceId", call_id as "callId", payload, attempts, due.status = 'running' as abandoned`)
  return rows[0]
}

async function run(job: Job) {
  // Only if nobody else has taken the job over in the meantime.
  const mine = sql`id = ${job.id} and attempts = ${job.attempts}`
  const handler = handlers[job.kind]
  const tries = setting('JOB_MAX_ATTEMPTS', 8)
  try {
    if (!handler) throw new Error('unknown kind of job')
    // Past its last try and still here: whatever ran it died. A new report of the call can also raise the count,
    // but then the job is queued, not abandoned while running.
    if (job.abandoned && job.attempts > tries) throw new JobError('it never finished')
    await handler.run(job)
    await db.execute(sql`update jobs set status = 'done', finished_at = now(), last_error = '' where ${mine}`)
  } catch (error) {
    // Our own messages only: what a library says could quote the conversation.
    const reason = error instanceof JobError ? error.message : (error as Error).name
    const last = job.attempts >= tries
    log(last ? 'error' : 'warn', last ? 'job.failed' : 'job.retry', { jobId: job.id, kind: job.kind, callId: job.callId, reason, attempts: job.attempts })
    // A give-up step that fails too must not leave the job to be picked up for ever.
    if (last) await handler?.giveUp(job).catch((e) => log('error', 'job.give_up_failed', { jobId: job.id, callId: job.callId, reason: (e as Error).name }))
    const wait = setting('JOB_RETRY_SECONDS', 10) * 2 ** (job.attempts - 1)
    await db.execute(
      last
        ? sql`update jobs set status = 'failed', finished_at = now(), last_error = ${reason} where ${mine}`
        : sql`update jobs set status = 'queued', run_after = now() + make_interval(secs => ${wait}), last_error = ${reason} where ${mine}`,
    )
  }
}

/** A failure whose message is safe to keep and log. */
export class JobError extends Error {}

const state = globalThis as unknown as { jobLanes?: number; jobTimer?: ReturnType<typeof setInterval>; automationTimer?: ReturnType<typeof setInterval>; outgoingTimer?: ReturnType<typeof setInterval>; campaignTimer?: ReturnType<typeof setInterval> }

/** Starts working through the due jobs without waiting for them. */
export function kickJobs() {
  if (process.env.JOBS === 'off') return
  while ((state.jobLanes ?? 0) < setting('JOBS_CONCURRENCY', 3)) {
    state.jobLanes = (state.jobLanes ?? 0) + 1
    let found = false
    void (async () => {
      for (let job = await claim(); job; job = await claim()) {
        found = true
        await run(job)
      }
    })()
      .catch((error) => log('error', 'jobs.unavailable', { reason: (error as Error).name }))
      .finally(() => {
        state.jobLanes!--
        if (found) kickJobs()
      })
  }
}

/** Looks for due jobs for as long as the website runs. */
export function startJobRunner() {
  if (process.env.JOBS === 'off' || state.jobTimer) return
  state.jobTimer = setInterval(kickJobs, setting('JOB_POLL_MS', 2000))
  state.jobTimer.unref()
  // The workflow rules (reminders and the morning summary) are looked at once a minute.
  state.automationTimer = setInterval(() => void runAutomations(), setting('AUTOMATION_POLL_MS', 60_000))
  state.automationTimer.unref()
  state.outgoingTimer = setInterval(() => void sendOutgoing(), setting('WEBHOOK_POLL_MS', 5000))
  state.outgoingTimer.unref()
  // Test campaigns: one made-up call for each running campaign at every turn.
  state.campaignTimer = setInterval(
    () => void advance(pool).catch((error) => log('error', 'campaigns.unavailable', { reason: (error as Error).name })),
    setting('CAMPAIGN_POLL_MS', 5000),
  )
  state.campaignTimer.unref()
}
