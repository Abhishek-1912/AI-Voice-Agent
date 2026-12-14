-- Invitation emails sent in the last day, to limit them. The address is kept only as a hash, and no row is tied to
-- its business by a key, so that cancelling an invitation or deleting a business does not reset the count.
create table invitation_sends (
  id bigserial primary key,
  workspace_id integer not null,
  sender_id text not null,
  recipient_hash text not null,
  sent_at timestamptz not null default now()
);
create index invitation_sends_recent on invitation_sends(sent_at);
