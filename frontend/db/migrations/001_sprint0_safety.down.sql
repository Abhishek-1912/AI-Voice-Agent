-- Removes what 001 added. The minutes ledger is lost. Changed greetings and verified accounts stay as they are.
drop table pending_deletions;
drop table usage_events;
alter table workspaces drop column max_concurrent, drop column daily_minutes;
drop index appointments_session;
drop index calls_session_global;
alter table calls
  drop column state, drop column state_reason, drop column ai_caller_id, drop column max_seconds, drop column ended_at,
  drop column processing, drop column processing_attempts, drop column processing_at,
  drop column recording_deleted_at, drop column content_deleted_at;
