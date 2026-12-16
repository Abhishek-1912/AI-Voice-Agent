-- Phone numbers for incoming calls. A business asks for one and the product owner gives it. The provider says where calls arrive: 'practice' means no real phone company yet.
create table phone_numbers (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  number text,
  status text not null check (status in ('requested', 'active', 'paused', 'released')),
  provider text not null default 'practice',
  requested_by text,
  requested_at timestamptz not null default now(),
  activated_at timestamptz,
  released_at timestamptz,
  check ((status = 'requested') = (number is null) or status = 'released')
);
-- A business has at most one open request or number. A released number can be given again.
create unique index phone_numbers_one_per_business on phone_numbers (workspace_id) where status <> 'released';
create unique index phone_numbers_number on phone_numbers (number) where status <> 'released' and number is not null;
