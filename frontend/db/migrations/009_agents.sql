-- AI callers get a draft, published versions that never change, and a status.
alter table ai_callers
  add column role text not null default '',
  add column description text not null default '',
  add column status text not null default 'draft' check (status in ('draft', 'published', 'paused', 'archived')),
  add column draft jsonb not null default '{}',
  add column draft_revision integer not null default 1,
  add column published_version_id integer,
  add column created_by text,
  add column archived_at timestamptz;

create table agent_versions (
  id serial primary key,
  workspace_id integer not null,
  agent_id integer not null,
  number integer not null,
  config jsonb not null,
  draft_revision integer not null,
  note text not null default '',
  created_by text,
  created_at timestamptz not null default now(),
  unique (agent_id, number),
  unique (agent_id, id),
  foreign key (workspace_id, agent_id) references ai_callers (workspace_id, id) on delete cascade
);
alter table ai_callers add constraint ai_callers_published
  foreign key (id, published_version_id) references agent_versions (agent_id, id) deferrable initially deferred;
alter table ai_callers add constraint ai_callers_live check (status <> 'published' or published_version_id is not null);
create function frozen_version() returns trigger language plpgsql as
  $$ begin raise exception 'A published version cannot be changed'; end $$;
create trigger agent_versions_frozen before update on agent_versions for each row execute function frozen_version();

-- Which settings a call ran with. A test call is one started to try the caller out.
alter table calls
  add column agent_version_id integer references agent_versions(id) on delete set null,
  add column channel text not null default 'browser' check (channel in ('browser', 'phone')),
  add column is_test boolean not null default false;

-- Every existing caller becomes version 1, published, so it goes on working as it did.
-- The settings are those configFromCaller in lib/agents/config.ts makes.
with split as (
  select a.id, array(
    select btrim(x, E' \t\r\n') from unnest(string_to_array(a.collect, ',')) with ordinality as u(x, o)
    where btrim(x, E' \t\r\n') <> '' order by o) as details
  from ai_callers a
), capped as (
  select id, case when cardinality(details) > 12 then details[1:11] || array_to_string(details[12:], ',') else details end as details
  from split
)
update ai_callers a set draft = jsonb_build_object(
  'schema', 1, 'name', a.name, 'role', '', 'language', a.language,
  'voice', jsonb_build_object('provider', '', 'voice', '', 'pace', 1),
  'greeting', a.greeting,
  'personality', jsonb_build_object('tone', '', 'formality', '', 'notes', ''),
  'instructions', a.instructions,
  'rules', jsonb_build_object('always', '[]'::jsonb, 'never', '[]'::jsonb),
  'knowledge', '[]'::jsonb, 'knowledgeIds', '[]'::jsonb,
  'fields', coalesce(
    (select jsonb_agg(jsonb_build_object('key', 'f' || o, 'label', label, 'ask', '', 'required', false) order by o)
     from unnest(c.details) with ordinality as u(label, o)), '[]'::jsonb),
  'capabilities', jsonb_build_object('booking', true, 'qualification', false),
  'handoff', jsonb_build_object('enabled', false, 'onRequest', false, 'topics', '[]'::jsonb, 'message', '', 'notifyUserId', null),
  'maxCallSeconds', 600)
from capped c where a.id = c.id;

insert into agent_versions (workspace_id, agent_id, number, config, draft_revision, note)
  select workspace_id, id, 1, draft, 1, 'Made from the earlier settings' from ai_callers;
update ai_callers a set status = 'published', published_version_id = v.id from agent_versions v where v.agent_id = a.id;
