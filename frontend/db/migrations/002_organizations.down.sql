-- Goes back to one person per business. Other members and open invitations are lost.
-- Fails, changing nothing, if a business has no owner or one person owns two businesses.
update workspaces w set owner_id = (
  select user_id from memberships m where m.workspace_id = w.id and m.role = 'owner' order by m.created_at limit 1
) where owner_id is null;
alter table workspaces alter column owner_id set not null;
alter table workspaces add constraint workspaces_owner_id_key unique (owner_id);
alter table workspaces drop constraint workspaces_owner_id_fkey;
alter table workspaces add constraint workspaces_owner_id_fkey foreign key (owner_id) references "user"(id) on delete cascade;
drop table invitations;
drop table memberships;
