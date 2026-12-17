-- Campaigns run in TEST MODE only: no phone rings, so these results are kept apart from real calls, money and limits.
create table campaigns (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  agent_id integer references ai_callers(id) on delete set null,
  name text not null,
  status text not null default 'Draft' check (status in ('Draft', 'Running', 'Paused', 'Stopped', 'Completed')),
  max_tries integer not null check (max_tries between 1 and 3),
  created_by text references "user"(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create table campaign_contacts (
  id serial primary key,
  workspace_id integer not null,
  campaign_id integer not null,
  lead_id integer not null,
  status text not null default 'Waiting' check (status in ('Waiting', 'Answered', 'No answer', 'Busy', 'Skipped')),
  result text check (result in ('Interested', 'Not interested', 'Call back')),
  note text not null default '',
  tries integer not null default 0,
  next_try_at timestamptz not null default '-infinity',
  unique (campaign_id, lead_id),
  foreign key (workspace_id, campaign_id) references campaigns (workspace_id, id) on delete cascade,
  foreign key (workspace_id, lead_id) references leads (workspace_id, id) on delete cascade
);
create index campaign_contacts_waiting on campaign_contacts (campaign_id, id) where status = 'Waiting';

create table campaign_attempts (
  id bigserial primary key,
  workspace_id integer not null,
  campaign_id integer not null,
  phone text not null,
  attempted_at timestamptz not null,
  foreign key (workspace_id, campaign_id) references campaigns (workspace_id, id) on delete cascade
);
create index campaign_attempts_number on campaign_attempts (workspace_id, phone, attempted_at);
