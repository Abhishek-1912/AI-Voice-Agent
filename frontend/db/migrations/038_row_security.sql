-- Hosting on Supabase: it offers every table in the public schema to the internet through its own data interface, using a
-- public key. Row security with no policy makes that interface see nothing. This app connects as the database owner, which
-- is not held to row security, so nothing in the app changes. Every table the app creates later must do the same:
-- the migration test fails for a table without it.
do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  loop
    execute format('alter table public.%I enable row level security', t.relname);
  end loop;
end $$;
