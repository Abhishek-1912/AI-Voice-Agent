-- The free joining credit is given once per person, not once per new business: a person could leave a business (or
-- delete their account and sign up again) and collect it again. Only a hash of the email is kept, so it outlives
-- the account without keeping the address.
create table welcome_grants (
  email_hash text primary key,
  granted_at timestamptz not null default now()
);
alter table welcome_grants enable row level security;

-- People who already had it.
insert into welcome_grants (email_hash)
select distinct encode(sha256(convert_to(lower(u.email), 'UTF8')), 'hex')
from "user" u
join workspaces w on w.owner_id = u.id
join wallet_entries e on e.workspace_id = w.id and e.kind = 'welcome';
