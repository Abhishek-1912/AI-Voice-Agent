import { platformEnv } from '@/lib/platform-settings'
import 'server-only'
import { redact, redactLines } from '@/lib/redact'
import { randomUUID } from 'node:crypto'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { calls, jobs, usageEvents, walletEntries, workspaces, type TranscriptLine } from '@/lib/db/schema'
import { activeStates, statusFor, type CallState } from '@/lib/call-state'
import { kickJobs } from '@/lib/jobs'
import { decide, limitsFrom, type Limits } from '@/lib/limits'
import { log } from '@/lib/log'
import { affordableSeconds, callCost, lowBalanceBelow, PRACTICE_CAMPAIGN, pricePerMinute } from '@/lib/money'

/** Set when the voice service never reported back. A later report from it still wins. */
const NO_REPORT = 'no report'
// What another voice service reports for a service that went silent. It is a guess: that one may still be running.
const WORKER_LOST = 'voice worker lost'

type Run = Pick<typeof db, 'execute'>

export async function reapStaleCalls(run: Run = db) {
  await run.execute(sql`
    update calls set state = 'FAILED', status = ${statusFor('FAILED')}, state_reason = ${NO_REPORT},
      outcome = 'Did not finish', summary = 'The call did not finish normally.', processing = 'done', ended_at = now()
    where (state in ('CREATED', 'QUEUED', 'RINGING') and started_at < now() - interval '2 minutes')
       or (state = 'ACTIVE' and started_at < now() - make_interval(secs => max_seconds + 300))`)
}

type NewCall = Pick<
  typeof calls.$inferInsert,
  'leadId' | 'aiCallerId' | 'agentVersionId' | 'agentVersion' | 'channel' | 'isTest' | 'contact' | 'phone' | 'direction' | 'agent' | 'language' | 'campaign'
>

/** Records a new call, if the limits allow one. The server makes the session id; the browser never does. */
export async function createCall(
  business: { id: number; plan: string; maxConcurrent: number | null; dailyMinutes: number | null },
  values: NewCall,
  // A shorter maximum than the plan's, from the AI caller's settings.
  atMost = Infinity,
): Promise<{ ok: true; call: typeof calls.$inferSelect; limits: Limits } | { ok: false; error: string }> {
  const env = await platformEnv()
  return db.transaction(async (tx) => {
    // One lock for every business: some limits are shared, and two calls must not both take the last line.
    await tx.execute(sql`select pg_advisory_xact_lock(7301)`)
    await reapStaleCalls(tx)
    const {
      rows: [usable],
    } = await tx.execute<{ blocked: boolean; price: number | null }>(
      sql`select blocked_at is not null as blocked, price_paise_per_minute as price from workspaces where id = ${business.id} and deletion_requested_at is null`,
    )
    if (!usable) return { ok: false as const, error: 'This business is being deleted.' }
    if (usable.blocked) return { ok: false as const, error: 'Calls are paused for your business. Please contact support.' }
    const {
      rows: [use],
    } = await tx.execute<{
      orgConnecting: number; orgActive: number; totalActive: number; orgSeconds: number; totalSeconds: number; orgCalls: number
      trial: boolean; trialActive: number; trialSeconds: number
    }>(sql`
      -- Free trials: on the free plan, no numbers of their own, and no payment that still stands.
      with trials as (
        select id from workspaces w
        where plan = 'free' and max_concurrent is null and daily_minutes is null
          and (select coalesce(sum(amount_paise), 0) from wallet_entries
               where workspace_id = w.id and kind in ('payment', 'payment_cancelled')) <= 0),
      running as (select workspace_id, max_seconds, state from calls where state in ('CREATED', 'QUEUED', 'RINGING', 'ACTIVE')),
      used as (
        select workspace_id, seconds from usage_events
        where started_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
      select
        (select count(*) from running where workspace_id = ${business.id} and state <> 'ACTIVE')::int as "orgConnecting",
        (select count(*) from running where workspace_id = ${business.id})::int as "orgActive",
        (select count(*) from running)::int as "totalActive",
        (coalesce((select sum(seconds) from used where workspace_id = ${business.id}), 0)
          + coalesce((select sum(max_seconds) from running where workspace_id = ${business.id}), 0))::int as "orgSeconds",
        (coalesce((select sum(seconds) from used), 0) + coalesce((select sum(max_seconds) from running), 0))::int as "totalSeconds",
        (select count(*) from used where workspace_id = ${business.id})::int as "orgCalls",
        exists (select 1 from trials where id = ${business.id}) as "trial",
        (select count(*) from running where workspace_id in (select id from trials))::int as "trialActive",
        (coalesce((select sum(seconds) from used where workspace_id in (select id from trials)), 0)
          + coalesce((select sum(max_seconds) from running where workspace_id in (select id from trials)), 0))::int as "trialSeconds"`)
    const limits = limitsFrom(process.env, { ...business, trial: use.trial })
    // What the wallet can pay for, after the calls already running, which hold their longest length.
    const price = values.campaign === PRACTICE_CAMPAIGN ? 0 : pricePerMinute(usable.price, env)
    let walletSeconds: number | null = null
    if (price > 0) {
      const {
        rows: [money],
      } = await tx.execute<{ balance: string; held: string }>(sql`
        select
          (select coalesce(sum(amount_paise), 0) from wallet_entries where workspace_id = ${business.id}) as balance,
          (select coalesce(sum(ceil(max_seconds * ${price}::numeric / 60)), 0) from calls
            where workspace_id = ${business.id} and state in ('CREATED', 'QUEUED', 'RINGING', 'ACTIVE') and campaign is distinct from ${PRACTICE_CAMPAIGN}) as held`)
      walletSeconds = affordableSeconds(Number(money.balance) - Number(money.held), price)
    }
    const allowed = decide(limits, { ...use, walletSeconds })
    if (!allowed.ok) {
      // A server-wide or free-trial limit: the operator has to know, because these are ours to raise.
      if (allowed.limit.startsWith('server_') || allowed.limit.startsWith('trial_')) log('warn', 'call.server_limit', { limit: allowed.limit, workspaceId: business.id })
      return { ok: false as const, error: allowed.error }
    }
    const [call] = await tx
      .insert(calls)
      .values({
        ...values,
        workspaceId: business.id,
        sessionId: randomUUID(),
        state: 'CREATED',
        status: statusFor('CREATED'),
        maxSeconds: Math.min(allowed.maxSeconds, atMost),
        outcome: 'Test call',
        summary: 'The summary appears when the call ends.',
      })
      .returning()
    return { ok: true as const, call, limits }
  })
}

export type VoiceEvent = {
  type: 'started' | 'ended'
  sessionId: string
  workspaceId: number
  callId: number
  state: CallState
  reason: string
  startedAt: string | null
  seconds: number
  lines: TranscriptLine[]
  slot: string | null
  handoff?: string
  handoffAt?: string | null
  metrics?: unknown
  usage?: Record<string, unknown>
  providers?: Record<string, unknown>
}

/** A count from the voice service: a sensible whole number, or nothing. */
const count = (sent: unknown) => (Number.isInteger(sent) && (sent as number) > 0 && (sent as number) <= 100_000_000 ? (sent as number) : 0)
const named = (sent: unknown) => (typeof sent === 'string' ? sent.slice(0, 80) : '')

/** Keeps only the known steps and their numbers, whatever was sent. */
function timings(sent: unknown) {
  const kept: Record<string, { count: number; average: number; max: number }> = {}
  for (const step of ['stt', 'llm', 'tts', 'reply']) {
    const value = (sent as Record<string, Record<string, unknown>> | undefined)?.[step]
    if (value && [value.count, value.average, value.max].every(Number.isFinite))
      kept[step] = { count: value.count as number, average: value.average as number, max: value.max as number }
  }
  return kept
}

/**
 * Saves what the voice service reports and returns the HTTP status to answer with.
 * The same report can arrive many times; it has its effect once. Anything but 2xx or 404 is sent again. What is made from the call is a background job.
 */
export async function applyVoiceEvent(event: VoiceEvent): Promise<number> {
  const env = await platformEnv()
  const mine = and(eq(calls.id, event.callId), eq(calls.workspaceId, event.workspaceId), eq(calls.sessionId, event.sessionId))
  const [call] = await db.select().from(calls).where(mine)
  if (!call) return 404

  if (event.type === 'started') {
    await db
      .update(calls)
      .set({ state: 'ACTIVE', status: statusFor('ACTIVE') })
      .where(and(mine, inArray(calls.state, ['CREATED', 'QUEUED', 'RINGING'])))
    return 200
  }

  const connected = event.startedAt !== null
  const seconds = connected ? Math.min(Math.max(Math.round(event.seconds), 0), 3600) : 0
  await db.transaction(async (tx) => {
    // For a business waiting to be deleted the minutes are recorded, but nothing more is made from the call.
    const [business] = await tx
      .select({ deleting: workspaces.deletionRequestedAt, price: workspaces.pricePaisePerMinute })
      .from(workspaces)
      .where(eq(workspaces.id, event.workspaceId))
    const worthSummarising = !business?.deleting && (event.state === 'COMPLETED' || event.lines.length > 0)
    // The report that the call started may not have arrived before this one.
    if (connected)
      await tx.execute(sql`
        insert into call_events (call_id, workspace_id, state, at)
        select id, workspace_id, 'ACTIVE', ${event.startedAt}::timestamptz from calls
        where id = ${call.id} and (state in ('CREATED', 'QUEUED', 'RINGING', 'ACTIVE') or state_reason = ${NO_REPORT})
        on conflict do nothing`)
    const saved = await tx
      .update(calls)
      .set({
        state: event.state,
        status: statusFor(event.state),
        stateReason: event.reason,
        durationSec: seconds,
        // Card, ID and code numbers are hidden before the words are kept.
        transcript: redactLines(event.lines),
        endedAt: new Date(),
        metrics: timings(event.metrics),
        handoffReason: redact(event.handoff ?? '').slice(0, 200),
        handoffAt: event.handoff && event.handoffAt ? new Date(event.handoffAt) : null,
        processing: worthSummarising ? 'pending' : 'done',
        ...(worthSummarising
          ? {}
          : business?.deleting
            ? { outcome: 'No summary', summary: 'Not made: the business is being deleted.' }
            : { outcome: 'Not connected', summary: 'The call did not connect.' }),
      })
      .where(
        and(
          mine,
          or(
            inArray(calls.state, [...activeStates]),
            eq(calls.stateReason, NO_REPORT),
            // The real report replaces a guess; the same guess again does nothing.
            event.reason === WORKER_LOST ? undefined : eq(calls.stateReason, WORKER_LOST),
          ),
        ),
      )
      .returning({ id: calls.id })
    if (saved.length && connected) {
      await tx
        .insert(usageEvents)
        .values({
          workspaceId: event.workspaceId,
          sessionId: event.sessionId,
          agent: call.agent,
          seconds,
          startedAt: new Date(event.startedAt!),
        })
        .onConflictDoUpdate({ target: usageEvents.sessionId, set: { seconds: sql`greatest(${usageEvents.seconds}, excluded.seconds)` } })
    }
    // What the AI used, kept apart from the call so deleting the call does not lose the cost.
    if (saved.length && event.type === 'ended')
      await tx.execute(sql`
        insert into ai_usage (session_id, workspace_id, stt_seconds, llm_in, llm_out, tts_characters, stt, llm, tts)
        values (${event.sessionId}, ${event.workspaceId}, ${count(seconds)}, ${count(event.usage?.llmIn)}, ${count(event.usage?.llmOut)},
          ${count(event.usage?.ttsCharacters)}, ${named(event.providers?.stt)}, ${named(event.providers?.llm)}, ${named(event.providers?.tts)})
        on conflict (session_id) do nothing`)
    // Charged with the minutes, once for each call. A repeated report that says the call was longer raises the charge.
    const practice = call.campaign === PRACTICE_CAMPAIGN
    const cost = connected && !practice ? callCost(seconds, pricePerMinute(business?.price ?? null, env)) : 0
    if (saved.length && cost > 0)
      await tx
        .insert(walletEntries)
        .values({ workspaceId: event.workspaceId, amountPaise: -cost, kind: 'call', ref: event.sessionId })
        .onConflictDoUpdate({ target: [walletEntries.kind, walletEntries.ref], set: { amountPaise: sql`least(${walletEntries.amountPaise}, excluded.amount_paise)` } })
    // The call shows what it cost, in rupees. A later report that says it was longer only raises it.
    if (saved.length && cost > 0) await tx.update(calls).set({ cost: sql`greatest(${calls.cost}, ${cost / 100})` }).where(eq(calls.id, call.id))
    // Each time the balance falls low, the owners are told once. A healthy balance (a top-up) lets it tell again.
    const price = pricePerMinute(business?.price ?? null, env)
    if (saved.length && connected && !practice && price > 0 && !business?.deleting) {
      const low = lowBalanceBelow(price, env)
      const { rows } = await tx.execute<{ balance: string }>(sql`select coalesce(sum(amount_paise), 0) as balance from wallet_entries where workspace_id = ${event.workspaceId}`)
      if (Number(rows[0].balance) < low) {
        const first = await tx.update(workspaces).set({ lowBalanceMailed: true }).where(and(eq(workspaces.id, event.workspaceId), eq(workspaces.lowBalanceMailed, false))).returning({ id: workspaces.id })
        if (first.length) await tx.insert(jobs).values({ kind: 'low_balance_mail', workspaceId: event.workspaceId, callId: event.callId }).onConflictDoNothing()
      } else await tx.update(workspaces).set({ lowBalanceMailed: false }).where(and(eq(workspaces.id, event.workspaceId), eq(workspaces.lowBalanceMailed, true)))
    }
    // Queued here so that a saved call can never be left without it.
    if (saved.length && worthSummarising)
      await tx
        .insert(jobs)
        .values({ kind: 'post_call', workspaceId: event.workspaceId, callId: event.callId, payload: { slot: event.slot } })
        // There is a job already if this report replaces a guess: make the summary again from the whole call.
        .onConflictDoUpdate({
          target: [jobs.kind, jobs.callId],
          set: { status: 'queued', attempts: sql`${jobs.attempts} + 1`, runAfter: sql`now()`, payload: sql`excluded.payload`, lastError: '', finishedAt: null },
        })
    // Once for each call, however often its report arrives.
    if (saved.length && event.handoff && !business?.deleting)
      await tx.insert(jobs).values({ kind: 'handoff_mail', workspaceId: event.workspaceId, callId: event.callId }).onConflictDoNothing()
  })
  kickJobs()
  return 200
}
