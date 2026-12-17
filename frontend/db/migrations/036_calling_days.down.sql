alter table campaigns
  drop constraint campaigns_at_once,
  drop column at_once;

alter table workspaces
  drop constraint workspaces_call_holidays,
  drop constraint workspaces_call_closed_days,
  drop column call_holidays,
  drop column call_closed_days;
