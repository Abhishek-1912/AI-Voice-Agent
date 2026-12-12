import { sql } from 'drizzle-orm'
import { integer, jsonb, numeric, pgTable, primaryKey, serial, text, timestamp } from 'drizzle-orm/pg-core'

export type ExtractedField = { label: string; value: string; confidence?: number }
export type TranscriptLine = { speaker: 'AI' | 'Caller'; text: string; t: string }

export const workspaces = pgTable('workspaces', {
  id: serial('id').primaryKey(),
  // Who created it. Access comes from memberships, not from this.
  ownerId: text('owner_id'),
  webhookKey: text('webhook_key').notNull().unique().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  fees: text('fees').notNull().default(''),
  info: text('info').notNull().default(''),
  opens: integer('opens').notNull().default(540),
  closes: integer('closes').notNull().default(1260),
  closedDays: integer('closed_days').notNull().default(0),
  maxConcurrent: integer('max_concurrent'),
  dailyMinutes: integer('daily_minutes'),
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
})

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
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
