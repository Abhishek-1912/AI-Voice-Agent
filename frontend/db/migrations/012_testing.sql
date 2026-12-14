-- Saved test cases for an AI employee, and how many test messages a business sent each day.
create table agent_test_cases (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  agent_id integer not null,
  name text not null,
  turns jsonb not null,
  last_run_at timestamptz,
  last_result jsonb,
  created_by text references "user"(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, agent_id) references ai_callers (workspace_id, id) on delete cascade
);
create index agent_test_cases_agent on agent_test_cases (workspace_id, agent_id);

create table test_usage (
  workspace_id integer not null references workspaces(id) on delete cascade,
  day date not null,
  messages integer not null default 0,
  primary key (workspace_id, day)
);
