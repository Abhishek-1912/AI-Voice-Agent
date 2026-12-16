-- Outgoing webhooks: one web address per business, and the messages waiting to be sent to it.
create table outgoing_hooks (
  workspace_id integer primary key references workspaces(id) on delete cascade,
  url text not null,
  -- Signs each message, so the receiver can check it came from here.
  secret text not null,
  last_sent_at timestamptz,
  last_ok boolean,
  last_note text not null default ''
);

create table outgoing_events (
  id bigserial primary key,
  workspace_id integer not null references outgoing_hooks(workspace_id) on delete cascade,
  event text not null,
  ref_id integer,
  attempts integer not null default 0,
  run_after timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index outgoing_events_due on outgoing_events (run_after);

-- Triggers, so that every way a lead, booking or call is saved is covered.
create function queue_outgoing(business integer, what text, ref integer) returns void language sql as $$
  insert into outgoing_events (workspace_id, event, ref_id) select workspace_id, what, ref from outgoing_hooks where workspace_id = business
$$;

-- One lead at a time only: a list uploaded at once would send thousands of messages.
create function outgoing_lead() returns trigger language plpgsql as $$
begin
  if (select count(*) from added) = 1 then
    perform queue_outgoing(workspace_id, 'lead.new', id) from added;
  end if;
  return null;
end $$;
create trigger outgoing_lead after insert on leads referencing new table as added for each statement execute function outgoing_lead();

create function outgoing_appointment() returns trigger language plpgsql as $$
begin
  perform queue_outgoing(new.workspace_id, 'appointment.booked', new.id);
  return null;
end $$;
create trigger outgoing_appointment after insert on appointments for each row execute function outgoing_appointment();

-- Calls the AI handled, once their summary is settled. A call that never connected is left out.
create function outgoing_call() returns trigger language plpgsql as $$
begin
  perform queue_outgoing(new.workspace_id, 'call.finished', new.id);
  return null;
end $$;
create trigger outgoing_call after update of processing on calls for each row
  when (new.processing = 'done' and old.processing is distinct from 'done' and new.state is not null and new.state <> 'CANCELLED')
  execute function outgoing_call();
