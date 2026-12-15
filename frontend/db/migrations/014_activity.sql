-- Who changed what in a business.
create table activity (
  id bigserial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  user_id text references "user"(id) on delete set null,
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index activity_workspace on activity (workspace_id, id desc);
