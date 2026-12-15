drop index appointments_reminder;
alter table appointments drop column reminder_tries;
alter table appointments drop column reminded_at;
alter table workspaces drop column summary_sent_on;
alter table workspaces drop column morning_summary;
alter table workspaces drop column reminder_hours;
