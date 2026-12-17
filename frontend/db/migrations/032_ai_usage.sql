-- What the AI used on each call. No link to the call or business row: the cost stays after they are deleted.
create table ai_usage (
  session_id text primary key,
  workspace_id integer not null,
  stt_seconds integer not null default 0,
  llm_in integer not null default 0,
  llm_out integer not null default 0,
  tts_characters integer not null default 0,
  stt text not null default '',
  llm text not null default '',
  tts text not null default '',
  created_at timestamptz not null default now()
);
create index ai_usage_time on ai_usage (created_at, workspace_id);
