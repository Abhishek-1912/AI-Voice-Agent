-- The old columns of ai_callers still hold what was live, so calls work as before.
alter table calls drop column agent_version_id, drop column channel, drop column is_test;
alter table ai_callers drop constraint ai_callers_published, drop constraint ai_callers_live;
drop table agent_versions;
drop function frozen_version();
alter table ai_callers
  drop column role, drop column description, drop column status, drop column draft, drop column draft_revision,
  drop column published_version_id, drop column created_by, drop column archived_at;
