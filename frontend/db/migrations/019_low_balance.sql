-- True after the owners were emailed that the wallet is nearly empty. It goes back to false when a call finds the balance healthy again, so each dip sends one email.
alter table workspaces add column low_balance_mailed boolean not null default false;
