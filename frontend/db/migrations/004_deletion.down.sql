-- Loses the deletion records and the retained minute records. Refused while a deletion is unfinished,
-- because removing the columns would bring that business back to life.
do $$ begin
  if exists (select 1 from business_deletions where cancelled_at is null and completed_at is null) then
    raise exception 'Cancel or finish the pending business deletions first';
  end if;
end $$;
drop trigger memberships_keep_an_owner on memberships;
drop function keep_an_owner();
alter table pending_deletions drop column deletion_id;
drop table account_deletions;
drop table billing_records;
drop table business_deletions;
alter table workspaces drop column deletion_requested_at;
