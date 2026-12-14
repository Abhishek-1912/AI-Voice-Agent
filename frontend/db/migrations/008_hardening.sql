-- A changed enquiry link can let the old one work for a while longer.
alter table workspaces add column webhook_key_previous text,
  add column webhook_previous_expires_at timestamptz,
  add column webhook_rotated_at timestamptz;
create unique index workspaces_webhook_previous on workspaces(webhook_key_previous) where webhook_key_previous is not null;

-- So that a recording that cannot be deleted now does not hold up the others.
alter table pending_deletions add column attempts integer not null default 0, add column last_tried_at timestamptz;
