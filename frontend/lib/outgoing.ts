// Sends what is waiting in outgoing_events to each business's web address. A message is claimed before it is
// sent, so only one website process sends it, and tried again when the other side does not accept it.
import 'server-only'
import { createHmac } from 'node:crypto'
import { lookup } from 'node:dns'
import { request as http } from 'node:http'
import { request as https } from 'node:https'
import type { LookupFunction } from 'node:net'
import { pool } from '@/lib/db'
import { hookUrlProblem, isPublicIp } from '@/lib/hook-address'
import { log } from '@/lib/log'
import { redact } from '@/lib/redact'

const MAX_TRIES = 5
export const allowLocalHooks = () => process.env.WEBHOOK_ALLOW_LOCAL === '1'

// The address is checked at the moment of connecting, so a name cannot be changed to a private one in between.
const publicOnly: LookupFunction = (host, options, callback) =>
  lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return callback(error, '', 4)
    if (!found.length || found.some((f) => !isPublicIp(f.address))) return callback(new Error('private address'), '', 4)
    if (options.all) return callback(null, found)
    callback(null, found[0].address, found[0].family)
  })

/** Posts the message. Returns how it went in words that are safe to show. Redirects are not followed. */
function post(address: string, body: string, secret: string) {
  return new Promise<{ ok: boolean; note: string }>((resolve) => {
    if (hookUrlProblem(address, allowLocalHooks())) return resolve({ ok: false, note: 'the address is not allowed' })
    const url = new URL(address)
    const send = url.protocol === 'https:' ? https : http
    const request = send(
      url,
      {
        method: 'POST',
        lookup: publicOnly,
        signal: AbortSignal.timeout(10_000),
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          'user-agent': 'UpliftCalls-Webhook',
          'x-upliftcalls-signature': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
        },
      },
      (response) => {
        const status = response.statusCode ?? 0
        resolve({ ok: status >= 200 && status < 300, note: `the other side answered ${status}` })
        response.destroy()
      },
    )
    request.on('error', () => resolve({ ok: false, note: 'the address could not be reached' }))
    request.end(body)
  })
}

// Read when sending, so a message carries what is saved now. No transcript, summary or recording is ever sent.
const sources: Record<string, string> = {
  'lead.new': `select name, phone, source, interest, consent from leads where id = $1 and workspace_id = $2`,
  'appointment.booked': `select name, phone, starts_at as "startsAt", status from appointments where id = $1 and workspace_id = $2`,
  'call.finished': `select contact, phone, direction, started_at as "startedAt", duration_sec as "durationSec", status, outcome, qualified, is_test as "test"
    from calls where id = $1 and workspace_id = $2`,
}

type Due = { id: string; workspaceId: number; event: string; refId: number | null; attempts: number; url: string; secret: string; business: string; deleting: Date | null }

async function claim() {
  const { rows } = await pool.query<Due>(`
    with due as materialized (
      select id from outgoing_events e2 where run_after <= now()
        and not exists (select 1 from workspaces s where s.id = e2.workspace_id and s.blocked_at is not null) order by run_after, id for update skip locked limit 1)
    update outgoing_events e set attempts = e.attempts + 1, run_after = now() + interval '2 minutes'
    from due, outgoing_hooks h, workspaces w
    where e.id = due.id and h.workspace_id = e.workspace_id and w.id = e.workspace_id
    returning e.id, e.workspace_id as "workspaceId", e.event, e.ref_id as "refId", e.attempts, h.url, h.secret,
      w.name as business, w.deletion_requested_at as deleting`)
  return rows[0]
}

async function deliver(due: Due) {
  const remove = () => pool.query('delete from outgoing_events where id = $1', [due.id])
  if (due.deleting) return remove()
  let data = {}
  if (due.event !== 'test') {
    const { rows } = await pool.query(sources[due.event], [due.refId, due.workspaceId])
    // Deleted since it was queued.
    if (!rows.length) return remove()
    data = rows[0]
    // Saved before redaction, it may still carry a card, ID or code number.
    if (typeof rows[0].outcome === 'string') rows[0].outcome = redact(rows[0].outcome)
  }
  const body = JSON.stringify({ id: Number(due.id), event: due.event, business: due.business, sentAt: new Date().toISOString(), data })
  const result = await post(due.url, body, due.secret)
  await pool.query('update outgoing_hooks set last_sent_at = now(), last_ok = $2, last_note = $3 where workspace_id = $1', [
    due.workspaceId,
    result.ok,
    result.ok ? '' : result.note,
  ])
  // A test is tried once: whoever pressed the button is waiting to see the answer.
  if (result.ok || due.event === 'test' || due.attempts >= MAX_TRIES) {
    if (!result.ok) log('warn', 'webhook.not_sent', { workspaceId: due.workspaceId, attempts: due.attempts })
    return remove()
  }
  const wait = (Number(process.env.WEBHOOK_RETRY_SECONDS) || 60) * 2 ** (due.attempts - 1)
  await pool.query('update outgoing_events set run_after = now() + make_interval(secs => $2) where id = $1', [due.id, wait])
}

let running = false

export async function sendOutgoing() {
  if (running) return
  running = true
  try {
    for (let due = await claim(); due; due = await claim()) await deliver(due)
  } catch (error) {
    log('error', 'webhook.failed', { reason: (error as Error).name })
  } finally {
    running = false
  }
}
