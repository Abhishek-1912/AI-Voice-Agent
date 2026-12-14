-- What a call showed about a lead, a request to be called back, and which employee serves each channel.
alter table calls
  add column qualified boolean,
  add column handoff_reason text not null default '',
  add column handoff_at timestamptz;

create table agent_channels (
  workspace_id integer not null references workspaces(id) on delete cascade,
  channel text not null check (channel in ('browser', 'phone')),
  agent_id integer not null,
  primary key (workspace_id, channel),
  foreign key (workspace_id, agent_id) references ai_callers (workspace_id, id) on delete cascade
);
