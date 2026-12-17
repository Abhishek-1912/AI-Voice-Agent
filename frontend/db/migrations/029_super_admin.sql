-- Super Admin safety: a record of the platform owner's own actions, two-step login, and why a business is suspended.
create table platform_audit (
  id bigserial primary key,
  -- No link to the person or the business: the record stays after either is deleted.
  actor_id text not null,
  actor_email text not null,
  action text not null,
  workspace_id integer,
  before jsonb,
  after jsonb,
  reason text not null,
  created_at timestamptz not null default now()
);
create function platform_audit_is_final() returns trigger language plpgsql as $$
begin
  raise exception 'The audit record cannot be changed or removed';
end $$;
create trigger platform_audit_final before update or delete or truncate on platform_audit
  for each statement execute function platform_audit_is_final();

alter table workspaces add column blocked_reason text not null default '';

-- The names better-auth's two-factor plugin uses.
alter table "user" add column "twoFactorEnabled" boolean not null default false;
create table "twoFactor" (
  id text primary key,
  secret text not null,
  "backupCodes" text not null,
  "userId" text not null references "user"(id) on delete cascade,
  verified boolean not null default true,
  "failedVerificationCount" integer not null default 0,
  "lockedUntil" timestamptz
);
create index two_factor_user on "twoFactor" ("userId");
create index two_factor_secret on "twoFactor" (secret);
