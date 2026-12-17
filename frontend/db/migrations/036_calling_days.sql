-- Which days a business does not call on, dates it skips, and how many calls a campaign makes at once. TEST MODE only for now.
-- closed days: bit i set means no calling on weekday i (Monday first). 126 is the most: at least one day stays open.
alter table workspaces
  add column call_closed_days integer not null default 0,
  add column call_holidays text[] not null default '{}',
  add constraint workspaces_call_closed_days check (call_closed_days between 0 and 126),
  add constraint workspaces_call_holidays check (cardinality(call_holidays) <= 60);

alter table campaigns
  add column at_once integer not null default 1,
  add constraint campaigns_at_once check (at_once between 1 and 5);
