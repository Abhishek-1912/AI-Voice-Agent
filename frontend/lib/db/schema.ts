import { sql } from 'drizzle-orm'
import { bigserial, boolean, date, integer, jsonb, numeric, pgTable, primaryKey, serial, text, timestamp, unique } from 'drizzle-orm/pg-core'

import type { AgentConfig } from '../agents/config.ts'

export type ExtractedField = { label: string; value: string; confidence?: number }
export type TranscriptLine = { speaker: 'AI' | 'Caller'; text: string; t: string }

export const workspaces = pgTable('workspaces', {
  id: serial('id').primaryKey(),
  // Who created it. Access comes from memberships, not from this.
  ownerId: text('owner_id'),
  webhookKey: text('webhook_key').notNull().unique().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  webhookKeyPrevious: text('webhook_key_previous'),
  webhookPreviousExpiresAt: timestamp('webhook_previous_expires_at', { withTimezone: true }),
  webhookRotatedAt: timestamp('webhook_rotated_at', { withTimezone: true }),
  calendarKey: text('calendar_key').unique(),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  fees: text('fees').notNull().default(''),
  info: text('info').notNull().default(''),
  opens: integer('opens').notNull().default(540),
  closes: integer('closes').notNull().default(1260),
  closedDays: integer('closed_days').notNull().default(0),
  // Calling rules for outbound calls (lib/calling-rules.ts).
  callFromMin: integer('call_from_min').notNull().default(600),
  callToMin: integer('call_to_min').notNull().default(1140),
  callsPerDay: integer('calls_per_day').notNull().default(1),
  callsPerWeek: integer('calls_per_week').notNull().default(3),
  callClosedDays: integer('call_closed_days').notNull().default(0),
  callHolidays: text('call_holidays').array().notNull().default(sql`'{}'`),
  // The AI employee who answers new enquiry-link leads in TEST MODE; null when switched off (lib/instant-leads.ts).
  instantAgentId: integer('instant_agent_id'),
  emailAlerts: boolean('email_alerts').notNull().default(true),
  lowBalanceMailed: boolean('low_balance_mailed').notNull().default(false),
  reminderHours: integer('reminder_hours'),
  morningSummary: boolean('morning_summary').notNull().default(false),
  summarySentOn: date('summary_sent_on'),
  plan: text('plan').notNull().default('free'),
  // This business's own numbers, in place of its plan's.
  maxConcurrent: integer('max_concurrent'),
  dailyMinutes: integer('daily_minutes'),
  // Set while the business waits to be deleted. Nothing may use it then.
  deletionRequestedAt: timestamp('deletion_requested_at', { withTimezone: true }),
  // Set by the product owner. A blocked business cannot start calls.
  blockedAt: timestamp('blocked_at', { withTimezone: true }),
  blockedReason: text('blocked_reason').notNull().default(''),
  // Paise for a minute of calling. Empty means the standard price.
  pricePaisePerMinute: integer('price_paise_per_minute'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const memberships = pgTable(
  'memberships',
  {
    workspaceId: integer('workspace_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
)

export const invitations = pgTable('invitations', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  email: text('email').notNull(),
  role: text('role').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  invitedBy: text('invited_by'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const aiCallers = pgTable('ai_callers', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  name: text('name').notNull(),
  language: text('language').notNull(),
  greeting: text('greeting').notNull(),
  instructions: text('instructions').notNull(),
  collect: text('collect').notNull().default(''),
  role: text('role').notNull().default(''),
  description: text('description').notNull().default(''),
  status: text('status').notNull().default('draft'),
  draft: jsonb('draft').$type<AgentConfig>().notNull().default(sql`'{}'::jsonb`),
  draftRevision: integer('draft_revision').notNull().default(1),
  publishedVersionId: integer('published_version_id'),
  createdBy: text('created_by'),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const leads = pgTable('leads', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  source: text('source').notNull().default('Manual entry'),
  stage: text('stage').notNull().default('New'),
  owner: text('owner').notNull().default('Unassigned'),
  budget: text('budget'),
  interest: text('interest'),
  consent: text('consent').notNull().default('Missing'),
  lastActivity: text('last_activity'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const calls = pgTable('calls', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  leadId: integer('lead_id'),
  sessionId: text('session_id'),
  // Set for calls the AI handled; null for calls typed in by hand. See lib/call-state.ts.
  state: text('state'),
  stateReason: text('state_reason').notNull().default(''),
  aiCallerId: integer('ai_caller_id'),
  maxSeconds: integer('max_seconds').notNull().default(600),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  processing: text('processing').notNull().default('none'),
  processingAttempts: integer('processing_attempts').notNull().default(0),
  processingAt: timestamp('processing_at', { withTimezone: true }),
  recordingDeletedAt: timestamp('recording_deleted_at', { withTimezone: true }),
  contentDeletedAt: timestamp('content_deleted_at', { withTimezone: true }),
  contact: text('contact').notNull(),
  phone: text('phone').notNull(),
  direction: text('direction').notNull(),
  agent: text('agent').notNull().default('Manual log'),
  agentVersion: text('agent_version').notNull().default(''),
  language: text('language').notNull().default('English'),
  durationSec: integer('duration_sec').notNull().default(0),
  status: text('status').notNull(),
  outcome: text('outcome').notNull(),
  campaign: text('campaign'),
  cost: numeric('cost', { mode: 'number' }).notNull().default(0),
  summary: text('summary').notNull().default(''),
  fields: jsonb('fields').$type<ExtractedField[]>().notNull().default([]),
  transcript: jsonb('transcript').$type<TranscriptLine[]>().notNull().default([]),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  // How long speech recognition, the model and the voice took. See backend/metrics.py.
  metrics: jsonb('metrics').notNull().default({}),
  agentVersionId: integer('agent_version_id'),
  channel: text('channel').notNull().default('browser'),
  isTest: boolean('is_test').notNull().default(false),
  // Whether every required lead question was answered. Null when the employee does not qualify leads.
  qualified: boolean('qualified'),
  outcomeCode: text('outcome_code'),
  intent: text('intent'),
  sentiment: text('sentiment'),
  qualityScore: integer('quality_score'),
  handoffReason: text('handoff_reason').notNull().default(''),
  handoffAt: timestamp('handoff_at', { withTimezone: true }),
})

export const agentVersions = pgTable('agent_versions', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  agentId: integer('agent_id').notNull(),
  number: integer('number').notNull(),
  config: jsonb('config').$type<AgentConfig>().notNull(),
  draftRevision: integer('draft_revision').notNull(),
  note: text('note').notNull().default(''),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const knowledgeItems = pgTable('knowledge_items', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  createdBy: text('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const agentChannels = pgTable(
  'agent_channels',
  {
    workspaceId: integer('workspace_id').notNull(),
    channel: text('channel').notNull(),
    agentId: integer('agent_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.channel] })],
)

export const demoRequests = pgTable('demo_requests', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  business: text('business').notNull(),
  phone: text('phone').notNull(),
  volume: text('volume').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const appointments = pgTable('appointments', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  sessionId: text('session_id'),
  name: text('name').notNull(),
  phone: text('phone').notNull().default('—'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('Requested'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
  reminderTries: integer('reminder_tries').notNull().default(0),
})

export const usageEvents = pgTable('usage_events', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  sessionId: text('session_id').notNull().unique(),
  agent: text('agent').notNull().default(''),
  seconds: integer('seconds').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
})

export const pendingDeletions = pgTable('pending_deletions', {
  sessionId: text('session_id').primaryKey(),
  deletionId: integer('deletion_id'),
  attempts: integer('attempts').notNull().default(0),
  lastTriedAt: timestamp('last_tried_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const businessDeletions = pgTable('business_deletions', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  requestedBy: text('requested_by').notNull(),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  purgeAfter: timestamp('purge_after', { withTimezone: true }).notNull(),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelledBy: text('cancelled_by'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error').notNull().default(''),
  removed: jsonb('removed').notNull().default({}),
})

export const billingRecords = pgTable('billing_records', {
  id: serial('id').primaryKey(),
  deletionId: integer('deletion_id').notNull(),
  workspaceId: integer('workspace_id').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  seconds: integer('seconds').notNull(),
})

export const accountDeletions = pgTable('account_deletions', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }).notNull().defaultNow(),
})

export const jobs = pgTable('jobs', {
  id: serial('id').primaryKey(),
  kind: text('kind').notNull(),
  workspaceId: integer('workspace_id').notNull(),
  callId: integer('call_id').notNull(),
  payload: jsonb('payload').notNull().default({}),
  status: text('status').notNull().default('queued'),
  attempts: integer('attempts').notNull().default(0),
  runAfter: timestamp('run_after', { withTimezone: true }).notNull().defaultNow(),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  lastError: text('last_error').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
})

export const callEvents = pgTable('call_events', {
  id: serial('id').primaryKey(),
  callId: integer('call_id').notNull(),
  workspaceId: integer('workspace_id').notNull(),
  state: text('state').notNull(),
  reason: text('reason').notNull().default(''),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
})

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  paidOn: date('paid_on').notNull(),
  method: text('method').notNull(),
  reference: text('reference').notNull().default(''),
  provider: text('provider').notNull().default('manual'),
  providerPaymentId: text('provider_payment_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
})

export const walletEntries = pgTable(
  'wallet_entries',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    workspaceId: integer('workspace_id').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    kind: text('kind').notNull(),
    ref: text('ref').notNull(),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.kind, table.ref)],
)

export const phoneNumbers = pgTable('phone_numbers', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  // Empty while it is only a request.
  number: text('number'),
  status: text('status').notNull(),
  provider: text('provider').notNull().default('practice'),
  requestedBy: text('requested_by'),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
  releasedAt: timestamp('released_at', { withTimezone: true }),
})

export const outgoingHooks = pgTable('outgoing_hooks', {
  workspaceId: integer('workspace_id').primaryKey(),
  url: text('url').notNull(),
  secret: text('secret').notNull(),
  lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
  lastOk: boolean('last_ok'),
  lastNote: text('last_note').notNull().default(''),
})

export const outgoingEvents = pgTable('outgoing_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  workspaceId: integer('workspace_id').notNull(),
  event: text('event').notNull(),
  refId: integer('ref_id'),
  attempts: integer('attempts').notNull().default(0),
  runAfter: timestamp('run_after', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
