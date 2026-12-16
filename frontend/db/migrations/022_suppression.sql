-- Do Not Call, kept by phone number and not tied to a lead, so deleting a lead does not forget it.
-- A number is taken off only with a reason, and the row stays as history.
create table suppressions (
  id bigserial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  phone text not null,
  source text not null,
  reason text not null default '',
  added_by text references "user"(id) on delete set null,
  added_at timestamptz not null default now(),
  removed_by text references "user"(id) on delete set null,
  removed_at timestamptz,
  removed_reason text
);
create unique index suppressions_active on suppressions (workspace_id, phone) where removed_at is null;

-- backfill
insert into suppressions (workspace_id, phone, source)
select workspace_id,
       case when length(digits) = 10 then '91' || digits
            when length(digits) = 11 and digits like '0%' then '91' || substr(digits, 2)
            else digits end,
       'upgrade'
from (select workspace_id, regexp_replace(phone, '\D', '', 'g') as digits from leads where stage = 'Do Not Contact' or consent = 'Revoked') numbers
where digits <> ''
on conflict do nothing
