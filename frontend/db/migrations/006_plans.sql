-- The plan a business is on. Its limits are in lib/limits.ts; max_concurrent and daily_minutes override them.
alter table workspaces add column plan text not null default 'free'
  constraint workspaces_plan_known check (plan in ('free', 'growth', 'professional', 'enterprise'));
