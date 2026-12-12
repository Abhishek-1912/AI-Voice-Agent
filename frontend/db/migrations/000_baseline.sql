-- Everything that existed before versioned migrations. Each statement is safe on a database that already has it.
-- The login tables are what the better-auth library expects; tests/integration/migration.test.mjs checks that.

create table if not exists "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null, "businessName" text not null);
create table if not exists "session" ("id" text not null primary key, "expiresAt" timestamptz not null, "token" text not null unique, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);
create table if not exists "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null);
create table if not exists "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);
create index if not exists "session_userId_idx" on "session" ("userId");
create index if not exists "account_userId_idx" on "account" ("userId");
create index if not exists "verification_identifier_idx" on "verification" ("identifier");

create table if not exists workspaces (
  id serial primary key,
  owner_id text not null unique references "user"(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists ai_callers (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  name text not null,
  language text not null,
  greeting text not null,
  instructions text not null,
  collect text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_callers_workspace on ai_callers(workspace_id);

create table if not exists leads (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  name text not null,
  phone text not null,
  source text not null default 'Manual entry',
  stage text not null default 'New',
  owner text not null default 'Unassigned',
  budget text,
  interest text,
  consent text not null default 'Missing',
  last_activity text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leads_workspace on leads(workspace_id);
create unique index if not exists leads_phone on leads(workspace_id, phone);

create table if not exists calls (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  lead_id integer,
  contact text not null,
  phone text not null,
  direction text not null,
  agent text not null default 'Manual log',
  agent_version text not null default '',
  language text not null default 'English',
  duration_sec integer not null default 0,
  status text not null,
  outcome text not null,
  campaign text,
  cost numeric not null default 0,
  summary text not null default '',
  fields jsonb not null default '[]',
  transcript jsonb not null default '[]',
  started_at timestamptz not null default now()
);
create index if not exists calls_workspace on calls(workspace_id);
alter table calls add column if not exists session_id text;
create unique index if not exists calls_session on calls(workspace_id, session_id);

-- Demo requests from the public website. They belong to us, not to any workspace.
create table if not exists demo_requests (
  id serial primary key,
  name text not null,
  email text not null,
  business text not null,
  phone text not null,
  volume text not null default '',
  created_at timestamptz not null default now()
);

-- Secret part of each business's webhook link.
alter table workspaces add column if not exists webhook_key text not null default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists workspaces_webhook_key on workspaces(webhook_key);

-- Booked times. One booking per business per slot unless cancelled.
create table if not exists appointments (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  session_id text,
  name text not null,
  phone text not null default '—',
  starts_at timestamptz not null,
  status text not null default 'Requested',
  created_at timestamptz not null default now()
);
create unique index if not exists appointments_slot on appointments(workspace_id, starts_at) where status <> 'Cancelled';

-- What the AI caller may tell callers. Times are minutes after midnight, India time.
alter table workspaces add column if not exists address text not null default '';
alter table workspaces add column if not exists fees text not null default '';
alter table workspaces add column if not exists info text not null default '';
alter table workspaces add column if not exists opens integer not null default 540;
alter table workspaces add column if not exists closes integer not null default 1260;
-- Weekly holidays as bits: Monday = 1, Tuesday = 2, ... Sunday = 64.
alter table workspaces add column if not exists closed_days integer not null default 0;
