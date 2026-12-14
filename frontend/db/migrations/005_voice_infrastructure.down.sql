-- Loses the job list, the call event record and the measurements. Calls still waiting for a summary stay 'pending'.
drop trigger calls_record_state on calls;
drop function record_call_state();
drop table call_events;
drop table jobs;
alter table calls drop column metrics;
