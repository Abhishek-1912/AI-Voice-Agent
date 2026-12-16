drop table outbound_attempts;
alter table workspaces
  drop constraint calling_rules,
  drop column call_from_min,
  drop column call_to_min,
  drop column calls_per_day,
  drop column calls_per_week;
