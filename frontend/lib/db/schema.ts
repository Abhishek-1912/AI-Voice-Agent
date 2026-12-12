import { sql } from 'drizzle-orm'
import { integer, jsonb, numeric, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core'

export type ExtractedField = { label: string; value: string; confidence?: number }
export type TranscriptLine = { speaker: 'AI' | 'Caller'; text: string; t: string }

export const workspaces = pgTable('workspaces', {
  id: serial('id').primaryKey(),
  ownerId: text('owner_id').notNull().unique(),
  webhookKey: text('webhook_key').notNull().unique().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  fees: text('fees').notNull().default(''),
  info: text('info').notNull().default(''),
  opens: integer('opens').notNull().default(540),
  closes: integer('closes').notNull().default(1260),
  closedDays: integer('closed_days').notNull().default(0),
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
