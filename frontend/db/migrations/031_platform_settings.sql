-- Settings the platform owner changes from the dashboard. A row overrides the server's setting of the same name.
create table platform_settings (
  key text primary key,
  value integer not null check (value >= 0),
  updated_at timestamptz not null default now()
);
