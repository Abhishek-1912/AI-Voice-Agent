-- A business (workspaces) can have several people, each with a role.

create table memberships (
  workspace_id integer not null references workspaces(id) on delete cascade,
  user_id text not null references "user"(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index memberships_user on memberships(user_id);
insert into memberships (workspace_id, user_id, role, created_at) select id, owner_id, 'owner', created_at from workspaces;

-- Access comes from memberships now. owner_id only records who created the business,
-- so deleting that person must not delete a business other people use.
alter table workspaces drop constraint workspaces_owner_id_key;
alter table workspaces alter column owner_id drop not null;
alter table workspaces drop constraint workspaces_owner_id_fkey;
alter table workspaces add constraint workspaces_owner_id_fkey foreign key (owner_id) references "user"(id) on delete set null;

create table invitations (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner', 'admin', 'member')),
  token_hash text not null unique,
  invited_by text references "user"(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index invitations_open on invitations(workspace_id, email) where accepted_at is null;
