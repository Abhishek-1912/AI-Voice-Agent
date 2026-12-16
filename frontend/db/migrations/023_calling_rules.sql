-- When and how often a business may call one number. The limits here are the widest the app allows;
-- they are a cautious default and have not been confirmed by a lawyer against the TRAI rules.
alter table workspaces
  add column call_from_min integer not null default 600,
  add column call_to_min integer not null default 1140,
  add column calls_per_day integer not null default 1,
  add column calls_per_week integer not null default 3,
  add constraint calling_rules check (
    call_from_min >= 540 and call_to_min <= 1260 and call_from_min < call_to_min
    and calls_per_day between 1 and 3 and calls_per_week between calls_per_day and 10);

-- Every outbound attempt that was allowed, by phone number, so deleting a lead does not reset the count.
create table outbound_attempts (
  id bigserial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  phone text not null,
  attempted_at timestamptz not null
);
create index outbound_attempts_number on outbound_attempts (workspace_id, phone, attempted_at);
