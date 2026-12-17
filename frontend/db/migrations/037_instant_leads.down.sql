drop index campaigns_one_instant;
alter table campaigns drop column is_instant;
alter table workspaces drop column instant_agent_id;
