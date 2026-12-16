-- A request to pay online. Money is added only when the gateway confirms this exact link and amount.
create table payment_orders (
  id serial primary key,
  workspace_id integer not null,
  amount_paise integer not null check (amount_paise > 0),
  link_id text unique,
  created_by text not null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index payment_orders_business on payment_orders (workspace_id, created_at);
