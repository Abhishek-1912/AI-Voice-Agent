-- Deleting a business (30 days to change your mind, then permanent) and deleting an account.

-- Set while a business waits to be deleted. Nothing may use it then.
alter table workspaces add column deletion_requested_at timestamptz;

-- The record of each deletion. Ids, dates and counts only: it outlives the business, so no names or contacts.
create table business_deletions (
  id serial primary key,
  workspace_id integer not null,
  requested_by text not null,
  requested_at timestamptz not null default now(),
  purge_after timestamptz not null,
  cancelled_at timestamptz,
  cancelled_by text,
  started_at timestamptz,
  completed_at timestamptz,
  attempts integer not null default 0,
  last_error text not null default '',
  removed jsonb not null default '{}'
);
create unique index business_deletions_open on business_deletions(workspace_id) where cancelled_at is null and completed_at is null;

-- What is kept for accounts after a business is gone. No app page reads this.
create table billing_records (
  id serial primary key,
  deletion_id integer not null references business_deletions(id),
  workspace_id integer not null,
  started_at timestamptz not null,
  seconds integer not null check (seconds >= 0)
);

create table account_deletions (
  id serial primary key,
  user_id text not null,
  deleted_at timestamptz not null default now()
);

-- Which recordings belong to a business deletion, so it is only finished when they are gone.
alter table pending_deletions add column deletion_id integer references business_deletions(id);

-- A business that exists always has an owner, whatever changes the members.
create function keep_an_owner() returns trigger language plpgsql as $$
begin
  if exists (select 1 from workspaces where id = old.workspace_id)
     and not exists (select 1 from memberships where workspace_id = old.workspace_id and role = 'owner') then
    raise exception 'A business must keep at least one owner';
  end if;
  return null;
end $$;
create constraint trigger memberships_keep_an_owner after update or delete on memberships
  deferrable initially deferred for each row when (old.role = 'owner') execute function keep_an_owner();
