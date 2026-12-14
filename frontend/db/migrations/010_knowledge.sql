-- Things a business tells its AI employees: notes, and questions with their answers.
create table knowledge_items (
  id serial primary key,
  workspace_id integer not null references workspaces(id) on delete cascade,
  kind text not null check (kind in ('note', 'faq')),
  title text not null check (length(title) between 1 and 160),
  content text not null check (length(content) between 1 and 4000),
  created_by text,
  updated_at timestamptz not null default now()
);
create index knowledge_items_workspace on knowledge_items(workspace_id);
