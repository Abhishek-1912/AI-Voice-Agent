-- Whether the owners are emailed when a call books an appointment or finds a qualified lead.
alter table workspaces add column email_alerts boolean not null default true;
