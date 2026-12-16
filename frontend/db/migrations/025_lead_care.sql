-- What happened to a lead (edits and notes), and follow-ups to do. Both go when the lead is deleted.
create table lead_events (
  id bigserial primary key,
  workspace_id integer not null,
  lead_id integer not null,
  kind text not null check (kind in ('edited', 'note')),
  text text not null,
  created_by text references "user"(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, lead_id) references leads (workspace_id, id) on delete cascade
);
create index lead_events_lead on lead_events (workspace_id, lead_id, id desc);

create table lead_tasks (
  id bigserial primary key,
  workspace_id integer not null,
  lead_id integer not null,
  title text not null,
  due_on date not null,
  created_by text references "user"(id) on delete set null,
  created_at timestamptz not null default now(),
  done_by text references "user"(id) on delete set null,
  done_at timestamptz,
  foreign key (workspace_id, lead_id) references leads (workspace_id, id) on delete cascade
);
create index lead_tasks_open on lead_tasks (workspace_id, due_on) where done_at is null;
