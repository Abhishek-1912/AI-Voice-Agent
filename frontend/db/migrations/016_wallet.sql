-- The rupee wallet: every movement of a business's money, as paise. Plus adds, minus takes. Never edited or erased.
-- No link to the business row: like payments, the record stays after the business is deleted.
create table wallet_entries (
  id bigserial primary key,
  workspace_id integer not null,
  amount_paise integer not null check (amount_paise <> 0),
  kind text not null check (kind in ('welcome', 'payment', 'payment_cancelled', 'credit', 'call')),
  -- What it is about: the payment, the call's session, the business. Makes each movement happen once.
  ref text not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (kind, ref)
);
create index wallet_entries_business on wallet_entries (workspace_id, id desc);

-- A business's own price for a minute of calling, in paise. Empty means the standard price.
alter table workspaces add column price_paise_per_minute integer check (price_paise_per_minute >= 0 and price_paise_per_minute <= 100000);

-- Businesses that exist now get the free credit and the payments already recorded.
insert into wallet_entries (workspace_id, amount_paise, kind, ref) select id, 10000, 'welcome', id::text from workspaces;
insert into wallet_entries (workspace_id, amount_paise, kind, ref)
  select p.workspace_id, p.amount_paise, 'payment', p.id::text from payments p
  where p.voided_at is null and exists (select 1 from workspaces w where w.id = p.workspace_id);
