-- Background jobs, the record of what happened to each call, and per-call measurements.

-- Work to do after a call. Written in the same transaction as the call, so it cannot get lost.
create table jobs (
  id serial primary key,
  kind text not null,
  workspace_id integer not null references workspaces(id) on delete cascade,
  call_id integer not null references calls(id) on delete cascade,
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts integer not null default 0,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index jobs_one_per_call on jobs(kind, call_id);
create index jobs_waiting on jobs(run_after) where status in ('queued', 'running');

-- One row per state a call reached. No words from the call.
create table call_events (
  id serial primary key,
  call_id integer not null references calls(id) on delete cascade,
  workspace_id integer not null references workspaces(id) on delete cascade,
  state text not null,
  reason text not null default '',
  at timestamptz not null default now(),
  unique (call_id, state)
);

create function record_call_state() returns trigger language plpgsql as $$
begin
  if new.state is not null and ((tg_op = 'INSERT' and new.state = 'CREATED') or (tg_op = 'UPDATE' and new.state is distinct from old.state)) then
    insert into call_events (call_id, workspace_id, state, reason) values (new.id, new.workspace_id, new.state, new.state_reason)
    on conflict do nothing;
  end if;
  return null;
end $$;
create trigger calls_record_state after insert or update of state on calls for each row execute function record_call_state();

alter table calls add column metrics jsonb not null default '{}';

-- Calls whose summary was still waiting get a job.
insert into jobs (kind, workspace_id, call_id)
select 'post_call', workspace_id, id from calls where processing in ('pending', 'running');
