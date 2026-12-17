-- Calling a new lead right away, in TEST MODE: a new lead from the enquiry link joins the business's own "New leads"
-- campaign, which runs under the same consent and calling rules as any other. No phone rings.
alter table workspaces add column instant_agent_id integer references ai_callers(id) on delete set null;

alter table campaigns add column is_instant boolean not null default false;
create unique index campaigns_one_instant on campaigns (workspace_id) where is_instant;
