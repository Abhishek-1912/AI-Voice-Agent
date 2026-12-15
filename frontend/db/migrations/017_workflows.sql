-- Fixed workflow rules: an emailed reminder before each appointment, and a morning summary.
alter table workspaces add column reminder_hours integer check (reminder_hours in (1, 2, 24));
alter table workspaces add column morning_summary boolean not null default false;
alter table workspaces add column summary_sent_on date;
alter table appointments add column reminded_at timestamptz;
alter table appointments add column reminder_tries integer not null default 0;
create index appointments_reminder on appointments (starts_at) where reminded_at is null and status <> 'Cancelled';
