-- Sprint 0: server-owned calls, usage records that survive deletion, limits and retention.
-- db/setup.mjs runs each file in this folder once, inside a transaction.

alter table calls add column state text check (state in ('CREATED','QUEUED','RINGING','ACTIVE','COMPLETED','FAILED','CANCELLED'));
alter table calls add column state_reason text not null default '';
alter table calls add column ai_caller_id integer references ai_callers(id) on delete set null;
alter table calls add column max_seconds integer not null default 600;
alter table calls add column ended_at timestamptz;
alter table calls add column processing text not null default 'none' check (processing in ('none','pending','running','done'));
alter table calls add column processing_attempts integer not null default 0;
alter table calls add column processing_at timestamptz;
alter table calls add column recording_deleted_at timestamptz;
alter table calls add column content_deleted_at timestamptz;
-- Calls made before this migration have ended. Typed-in calls keep state null.
update calls set state = 'COMPLETED', processing = 'done' where session_id is not null;

-- A session id belongs to exactly one call, whichever business it is.
create unique index calls_session_global on calls(session_id) where session_id is not null;
create unique index appointments_session on appointments(session_id) where session_id is not null;

-- One row per connected call. It holds no customer data, so deleting a call does not delete the usage.
create table usage_events (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  session_id text not null unique,
  agent text not null default '',
  seconds integer not null,
  started_at timestamptz not null
);
create index usage_events_time on usage_events(started_at, workspace_id);
insert into usage_events (workspace_id, session_id, agent, seconds, started_at)
  select workspace_id, session_id, agent, duration_sec, started_at from calls where session_id is not null;

-- Null means the default limit. Change these to give one business more.
alter table workspaces add column max_concurrent integer check (max_concurrent >= 0);
alter table workspaces add column daily_minutes integer check (daily_minutes >= 0);

-- Recordings that still have to be removed from the voice service.
create table pending_deletions (
  session_id text primary key,
  created_at timestamptz not null default now()
);

-- Accounts made before email verification existed keep working.
update "user" set "emailVerified" = true;

-- The call now always says it is an AI and is recorded, so remove that from our old ready-made greetings.
update ai_callers set greeting = 'మీకు ఎలా సహాయం చేయగలను?'
  where greeting = 'నమస్కారం, నేను AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. మీకు ఎలా సహాయం చేయగలను?';
update ai_callers set greeting = 'ఇది క్లినిక్ రిసెప్షన్. మీకు ఎలా సహాయం చేయగలను?'
  where greeting = 'నమస్కారం, నేను క్లినిక్ AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. మీకు ఎలా సహాయం చేయగలను?';
update ai_callers set greeting = 'ఇది స్కూల్ అడ్మిషన్ డెస్క్. అడ్మిషన్ గురించి తెలుసుకోవాలనుకుంటున్నారా?'
  where greeting = 'నమస్కారం, నేను స్కూల్ AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. అడ్మిషన్ గురించి తెలుసుకోవాలనుకుంటున్నారా?';
update ai_callers set greeting = 'మీ ప్రాపర్టీ ఎంక్వైరీ గురించి మాట్లాడవచ్చా?'
  where greeting = 'నమస్కారం, నేను AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. మీ ప్రాపర్టీ ఎంక్వైరీ గురించి మాట్లాడవచ్చా?';
