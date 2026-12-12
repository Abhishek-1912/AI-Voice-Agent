-- Rules the database now enforces itself. If existing rows break one, nothing changes.

alter table workspaces add constraint workspaces_hours check (opens >= 0 and closes <= 1440 and opens < closes);
alter table workspaces add constraint workspaces_closed_days check (closed_days between 0 and 126);
alter table ai_callers add constraint ai_callers_language check (language in ('Telugu', 'Hindi', 'English'));
alter table leads add constraint leads_stage
  check (stage in ('New', 'Contacted', 'Qualified', 'Appointment Booked', 'Visited', 'Won', 'Lost', 'Do Not Contact'));
alter table leads add constraint leads_consent check (consent in ('Verified', 'Missing', 'Revoked'));
alter table appointments add constraint appointments_status check (status in ('Requested', 'Confirmed', 'Cancelled'));
alter table calls add constraint calls_direction check (direction in ('Inbound', 'Outbound'));
alter table calls add constraint calls_duration check (duration_sec >= 0);
alter table usage_events add constraint usage_events_seconds check (seconds >= 0);

-- A call can only point at a lead or AI caller of the same business.
update calls c set lead_id = null
  where lead_id is not null and not exists (select 1 from leads l where l.id = c.lead_id and l.workspace_id = c.workspace_id);
update calls c set ai_caller_id = null
  where ai_caller_id is not null and not exists (select 1 from ai_callers a where a.id = c.ai_caller_id and a.workspace_id = c.workspace_id);
alter table leads add constraint leads_of_workspace unique (workspace_id, id);
alter table ai_callers add constraint ai_callers_of_workspace unique (workspace_id, id);
alter table calls drop constraint calls_ai_caller_id_fkey;
alter table calls add constraint calls_ai_caller foreign key (workspace_id, ai_caller_id)
  references ai_callers (workspace_id, id) on delete set null (ai_caller_id);
alter table calls add constraint calls_lead foreign key (workspace_id, lead_id)
  references leads (workspace_id, id) on delete set null (lead_id);
