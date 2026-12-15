-- Owner dashboard: blocking a business, and the money received from businesses.
alter table workspaces add column blocked_at timestamptz;

-- No link to the business row: a record of money received stays after the business is deleted.
create table payments (
  id serial primary key,
  workspace_id integer not null,
  amount_paise integer not null check (amount_paise > 0),
  paid_on date not null,
  method text not null check (method in ('upi', 'bank', 'cash', 'card', 'other')),
  reference text not null default '',
  -- 'manual' is typed in by the owner. A payment gateway will use its own name and payment id.
  provider text not null default 'manual',
  provider_payment_id text,
  created_at timestamptz not null default now(),
  -- A wrong entry is cancelled, never erased.
  voided_at timestamptz,
  unique (provider, provider_payment_id)
);
create index payments_business on payments(workspace_id, paid_on);
