-- Secret part of each business's calendar link. Empty until an owner or admin makes one.
alter table workspaces add column calendar_key text;
create unique index workspaces_calendar_key on workspaces(calendar_key) where calendar_key is not null;
