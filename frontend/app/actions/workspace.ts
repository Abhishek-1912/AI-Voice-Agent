'use server'

import { redact } from '@/lib/redact'
import { and, eq, ne, sql } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { record } from '@/lib/activity'
import { addLeads, type NewLead } from '@/lib/consent'
import { evidenceFrom } from '@/lib/consent-rules'
import { db, pool } from '@/lib/db'
import { appointments, calls, workspaces } from '@/lib/db/schema'
import { leadStages, type LeadStage } from '@/lib/demo-data'
import { clockTime, weekDays } from '@/lib/hours'
import { indianMobile, readLeads } from '@/lib/leads-import'
import { log } from '@/lib/log'
import { can } from '@/lib/permissions'
import { setStage } from '@/lib/suppression'
import { rotateWebhookKey } from '@/lib/webhook'
import { randomBytes } from 'node:crypto'
import { hookUrlProblem } from '@/lib/hook-address'
import { allowLocalHooks } from '@/lib/outgoing'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

export type FormState = { ok: boolean; error?: string; message?: string }

const forbidden: FormState = { ok: false, error: 'Only an owner or admin can do this.' }
const switched: FormState = { ok: false, error: SWITCHED }

const consentValues = ['Verified', 'Missing', 'Revoked'] as const
const directions = ['Inbound', 'Outbound'] as const
const callStatuses = ['Completed', 'Transferred', 'No answer', 'Busy', 'Failed'] as const

function text(form: FormData, key: string, max: number, required = false) {
  const raw = form.get(key)
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (required && !value) throw new Error(`${key} is required`)
  if (value.length > max) throw new Error(`${key} must be at most ${max} characters`)
  return value
}

/** What the form says about how consent was given or withdrawn. Throws with the message to show. */
function evidence(form: FormData, status: 'granted' | 'withdrawn') {
  const result = evidenceFrom(status, { method: text(form, 'consentMethod', 40), wording: text(form, 'consentWording', 600), obtainedOn: text(form, 'consentDate', 10) })
  if (!result.ok) throw new Error(result.error)
  return result.evidence
}

function oneOf<T extends string>(value: string, allowed: readonly T[], label: string): T {
  if (!(allowed as readonly string[]).includes(value)) throw new Error(`Invalid ${label}`)
  return value as T
}

function phone(form: FormData) {
  const value = text(form, 'phone', 24, true)
  if (!/^\+?[0-9•\s-]{6,24}$/.test(value)) throw new Error('Enter a valid phone number')
  return value
}

/** "09:30" as minutes after midnight. Only the hour or half hour is accepted. */
function halfHour(value: string) {
  const match = /^([01]\d|2[0-3]):(00|30)$/.exec(value)
  if (!match) throw new Error('Choose a time on the hour or half hour')
  return Number(match[1]) * 60 + Number(match[2])
}

export async function saveEmailAlerts(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  if (!can(workspace.role, 'business.edit')) return forbidden
  const on = form.get('emailAlerts') === 'on'
  // Nothing comes back when it was already set this way.
  const [changed] = await db
    .update(workspaces)
    .set({ emailAlerts: on })
    .where(and(eq(workspaces.id, workspace.id), ne(workspaces.emailAlerts, on)))
    .returning({ id: workspaces.id })
  if (changed) await record(workspace.id, workspace.userId, `Switched email alerts ${on ? 'on' : 'off'}`)
  revalidatePath('/app/business')
  return { ok: true, message: 'Saved' }
}

export async function saveWorkflows(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  if (!can(workspace.role, 'business.edit')) return forbidden
  const chosen = String(form.get('reminderHours') ?? '')
  if (!['', '1', '2', '24'].includes(chosen)) return { ok: false, error: 'Choose Off, 1, 2 or 24 hours.' }
  const hours = chosen ? Number(chosen) : null
  const summary = form.get('morningSummary') === 'on'
  const [was] = await db.select({ hours: workspaces.reminderHours, summary: workspaces.morningSummary }).from(workspaces).where(eq(workspaces.id, workspace.id))
  // Switched on in the middle of a day, the first summary comes the next morning.
  await db.execute(sql`
    update workspaces set reminder_hours = ${hours}::int, morning_summary = ${summary},
      summary_sent_on = case when ${summary} and not morning_summary then (now() at time zone 'Asia/Kolkata')::date else summary_sent_on end
    where id = ${workspace.id}`)
  if (was.hours !== hours || was.summary !== summary) await record(workspace.id, workspace.userId, 'Changed the workflow rules')
  revalidatePath('/app/workflows')
  return { ok: true, message: 'Saved' }
}

export async function saveBusinessInfo(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  if (!can(workspace.role, 'business.edit')) return forbidden
  const current = () => db.select().from(workspaces).where(eq(workspaces.id, workspace.id))
  const [was] = await current()
  try {
    const opens = halfHour(text(form, 'opens', 5, true))
    const closes = halfHour(text(form, 'closes', 5, true))
    if (closes <= opens) throw new Error('Closing time must be after opening time')
    const closedDays = weekDays.reduce((bits, day, i) => (form.get(`closed-${day}`) ? bits | (1 << i) : bits), 0)
    if (closedDays === 127) throw new Error('Keep at least one day open')
    await db
      .update(workspaces)
      .set({
        name: text(form, 'name', 120, true),
        address: text(form, 'address', 300),
        fees: text(form, 'fees', 600),
        info: text(form, 'info', 1500),
        opens,
        closes,
        closedDays,
      })
      .where(eq(workspaces.id, workspace.id))
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not save' }
  }
  const [now] = await current()
  if (JSON.stringify(was) !== JSON.stringify(now)) await record(workspace.id, workspace.userId, 'Changed the business info')
  // The name is also shown in the sidebar.
  revalidatePath('/app', 'layout')
  revalidatePath('/app/appointments')
  return { ok: true, message: 'Saved. The next call will use this.' }
}

export async function addAppointment(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  try {
    // The form gives India time without a zone.
    const startsAt = new Date(`${text(form, 'startsAt', 16, true)}:00+05:30`)
    if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() < Date.now()) throw new Error('Choose a time in the future')
    const [hour, minute] = String(form.get('startsAt')).slice(11).split(':').map(Number)
    const [{ opens, closes, closedDays }] = await db
      .select({ opens: workspaces.opens, closes: workspaces.closes, closedDays: workspaces.closedDays })
      .from(workspaces)
      .where(eq(workspaces.id, workspace.id))
    // getUTCDay on the plain date: Sunday is 0, so shift to Monday first.
    const day = (new Date(String(form.get('startsAt')).slice(0, 10)).getUTCDay() + 6) % 7
    if (closedDays & (1 << day)) throw new Error(`You are closed on ${weekDays[day]}s`)
    const start = hour * 60 + minute
    if (minute % 30 !== 0 || start < opens || start + 30 > closes)
      throw new Error(`Choose ${clockTime(opens)} to ${clockTime(closes)}, on the hour or half hour`)
    const added = await db
      .insert(appointments)
      .values({ workspaceId: workspace.id, name: text(form, 'name', 120, true), startsAt, status: 'Confirmed' })
      .onConflictDoNothing()
      .returning({ id: appointments.id })
    if (added.length === 0) throw new Error('That time is already booked')
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not save' }
  }
  revalidatePath('/app/appointments')
  return { ok: true, message: 'Appointment saved' }
}

export async function setAppointmentStatus(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const id = Number(form.get('id'))
  const status = String(form.get('status'))
  if (!Number.isInteger(id)) throw new Error('Invalid appointment')
  await db
    .update(appointments)
    .set({ status: oneOf(status, ['Confirmed', 'Cancelled'] as const, 'status') })
    .where(and(eq(appointments.id, id), eq(appointments.workspaceId, workspace.id), ne(appointments.status, 'Cancelled')))
  revalidatePath('/app/appointments')
  return { ok: true }
}

export async function createLead(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  try {
    const mobile = indianMobile(phone(form))
    if (!mobile) throw new Error('Enter a 10-digit mobile number')
    const consent = oneOf(text(form, 'consent', 20) || 'Missing', consentValues, 'consent')
    const lead = {
      name: text(form, 'name', 120, true),
      phone: mobile,
      source: text(form, 'source', 60) || 'Manual entry',
      stage: oneOf(text(form, 'stage', 40) || 'New', leadStages, 'stage'),
      owner: text(form, 'owner', 80) || 'Unassigned',
      budget: text(form, 'budget', 60) || null,
      interest: text(form, 'interest', 120) || null,
    }
    const row: NewLead =
      consent === 'Missing'
        ? { ...lead, status: consent }
        : { ...lead, status: consent, evidence: evidence(form, consent === 'Verified' ? 'granted' : 'withdrawn') }
    const added = await addLeads(pool, { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role }, [row], 'lead_form')
    if (added.length === 0) throw new Error('This phone number is already in your list')
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not save lead' }
  }
  revalidatePath('/app/leads')
  return { ok: true, message: 'Lead saved' }
}

export async function updateLeadStage(form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  const id = Number(form.get('id'))
  const stage = String(form.get('stage')) as LeadStage
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid lead')
  const next = oneOf(stage, leadStages, 'stage')
  const result = await setStage(pool, { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role }, id, next)
  if (!result.ok) return result
  revalidatePath('/app/leads')
  return { ok: true }
}

export async function logCall(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  try {
    const minutes = Number(text(form, 'minutes', 6) || '0')
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 240) throw new Error('Duration must be 0–240 minutes')
    const contact = text(form, 'contact', 120, true)
    const status = oneOf(text(form, 'status', 20, true), callStatuses, 'status')
    const outcome = redact(text(form, 'outcome', 160, true))

    await db.insert(calls).values({
      workspaceId: workspace.id,
      contact,
      phone: phone(form),
      direction: oneOf(text(form, 'direction', 10, true), directions, 'direction'),
      language: text(form, 'language', 40) || 'English',
      durationSec: Math.round(minutes * 60),
      status,
      outcome,
      campaign: text(form, 'campaign', 120) || null,
      summary: redact(text(form, 'summary', 2000)),
    })
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not save call' }
  }
  revalidatePath('/app/calls')
  revalidatePath('/app')
  return { ok: true, message: 'Call logged' }
}

export async function rotateWebhook(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  if (!can(workspace.role, 'webhook.rotate')) return forbidden
  const keep = form.get('keep') === '24' ? 24 : 0
  if (!(await rotateWebhookKey(workspace.id, keep)))
    return { ok: false, error: 'The link before this one still works, and only one old link can be kept. Choose “stop the old one now”, or try again tomorrow.' }
  await record(workspace.id, workspace.userId, 'Made a new webhook link')
  revalidatePath('/app/leads')
  return { ok: true, message: keep ? 'New link made. The old one works for 24 more hours.' : 'New link made. The old one has stopped.' }
}

export type ImportState = FormState & { rejected?: string[] }

export async function importLeads(_prev: ImportState, form: FormData): Promise<ImportState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  if (!can(workspace.role, 'leads.import')) return forbidden
  try {
    const file = form.get('file')
    if (!(file instanceof File) || file.size === 0) throw new Error('Choose a CSV file')
    if (file.size > 500_000) throw new Error('The file is too big. Keep it under 500 KB.')
    const { rows, rejected, repeated } = readLeads(await file.text())

    // A file that says "yes" for anyone needs to say how they agreed and to what. Nothing is added without it.
    const given = rows.some((r) => r.consent === 'Verified') ? evidence(form, 'granted') : null
    const added = await addLeads(
      pool,
      { workspaceId: workspace.id, userId: workspace.userId, role: workspace.role },
      rows.map(({ consent, ...r }): NewLead => ({ ...r, source: 'CSV upload', ...(consent === 'Verified' && given ? { status: 'Verified', evidence: given } : { status: 'Missing' }) })),
      'csv_import',
    )
    if (added.length) await record(workspace.id, workspace.userId, 'Imported leads', `${added.length} added`)
    revalidatePath('/app/leads')
    revalidatePath('/app')
    const duplicates = repeated + rows.length - added.length
    return { ok: true, message: `Added ${added.length}. Duplicates skipped: ${duplicates}. Rejected: ${rejected.length}.`, rejected: rejected.slice(0, 20) }
  } catch (e) {
    log('error', 'leads.import_failed', { workspaceId: workspace.id, error: e })
    const message = e instanceof Error && !e.message.startsWith('Failed query') ? e.message : 'Could not read the file'
    return { ok: false, error: message }
  }
}

export async function saveOutgoingHook(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  if (!can(workspace.role, 'business.edit')) return forbidden
  const url = String(form.get('url') ?? '').trim()
  if (!url) {
    const { rowCount } = await pool.query('delete from outgoing_hooks where workspace_id = $1', [workspace.id])
    if (rowCount) await record(workspace.id, workspace.userId, 'Removed the outgoing web address')
  } else {
    const problem = hookUrlProblem(url, allowLocalHooks())
    if (problem) return { ok: false, error: problem }
    // The secret stays when only the address changes. The last result belonged to the old address.
    const { rowCount } = await pool.query(
      `insert into outgoing_hooks as h (workspace_id, url, secret) values ($1, $2, $3)
       on conflict (workspace_id) do update set url = excluded.url, last_sent_at = null, last_ok = null, last_note = ''
       where h.url <> excluded.url`,
      [workspace.id, url, randomBytes(32).toString('hex')],
    )
    if (rowCount) await record(workspace.id, workspace.userId, 'Changed the outgoing web address')
  }
  revalidatePath('/app/integrations')
  return { ok: true, message: url ? 'Saved' : 'Removed' }
}

export async function testOutgoingHook(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  if (!can(workspace.role, 'business.edit')) return forbidden
  // One waiting test at a time, however often the button is pressed.
  await pool.query(
    `insert into outgoing_events (workspace_id, event)
     select workspace_id, 'test' from outgoing_hooks h
     where workspace_id = $1 and not exists (select 1 from outgoing_events e where e.workspace_id = h.workspace_id and e.event = 'test')`,
    [workspace.id],
  )
  return { ok: true, message: 'Test sent. Reload this page in a few seconds to see the result.' }
}

export async function changeCalendarLink(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return switched
  if (!can(workspace.role, 'business.edit')) return forbidden
  const on = form.get('turn') === 'on'
  await db
    .update(workspaces)
    .set({ calendarKey: on ? randomBytes(16).toString('hex') : null })
    .where(eq(workspaces.id, workspace.id))
  await record(workspace.id, workspace.userId, on ? 'Made a new calendar link' : 'Turned off the calendar link')
  revalidatePath('/app/appointments')
  return { ok: true }
}
