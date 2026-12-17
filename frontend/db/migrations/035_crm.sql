-- A link to the business's own CRM, in TEST MODE: which fields match, and a log of what would be sent. Nothing is sent yet.
create table crm_connections (
  workspace_id integer primary key references workspaces(id) on delete cascade,
  provider text not null check (provider in ('zoho', 'hubspot')),
  field_map jsonb not null,
  connected_at timestamptz not null default now()
);

create table crm_sync_log (
  id bigserial primary key,
  workspace_id integer not null,
  lead_id integer not null,
  provider text not null,
  status text not null check (status in ('Test', 'Sent', 'Failed')),
  -- Only the lead's own details, as mapped. Never a call, transcript, summary or recording.
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, lead_id, provider),
  foreign key (workspace_id, lead_id) references leads (workspace_id, id) on delete cascade
);
create index crm_sync_log_recent on crm_sync_log (workspace_id, id desc);
