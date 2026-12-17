-- A person the platform owner has stopped from signing in.
alter table "user" add column "disabledAt" timestamptz;
