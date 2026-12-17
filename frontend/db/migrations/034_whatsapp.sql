-- WhatsApp messages in TEST MODE: templates the business writes, and a record of each message. Nothing is sent yet.
create table whatsapp_templates (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  name text not null,
  body text not null,
  created_by text references "user"(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create unique index whatsapp_templates_name on whatsapp_templates (workspace_id, lower(name));

create table whatsapp_messages (
  id bigserial primary key,
  workspace_id integer not null,
  lead_id integer not null,
  -- Kept as a number only: the words are saved in the message, so it stays when the template is removed.
  template_id integer,
  body text not null,
  status text not null check (status in ('Test', 'Sent', 'Failed')),
  created_by text references "user"(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, lead_id) references leads (workspace_id, id) on delete cascade
);
create index whatsapp_messages_lead on whatsapp_messages (workspace_id, lead_id, id desc);
