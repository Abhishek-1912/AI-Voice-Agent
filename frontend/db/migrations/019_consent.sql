-- Evidence of consent: who recorded it, when the person agreed, how, and the words they agreed to.
-- Rows are only added, never changed: a withdrawal is a new row. leads.consent stays the current state.
create table consent_records (
  id bigserial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  lead_id integer not null references leads(id) on delete cascade,
  phone text not null,
  status text not null check (status in ('granted', 'withdrawn')),
  method text not null check (method in ('website_form', 'phone_call', 'in_person', 'written', 'message')),
  wording text not null default '',
  obtained_on date not null,
  recorded_by text references "user"(id) on delete set null,
  source text not null,
  created_at timestamptz not null default now(),
  constraint consent_wording check (status <> 'granted' or length(btrim(wording)) > 0)
);
create index consent_records_lead on consent_records (workspace_id, lead_id, id desc);
