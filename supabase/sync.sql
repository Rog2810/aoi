-- Aoi's synced copy. Run once in a new Supabase project: SQL Editor › New query › paste all of this › Run.
-- Running it again changes nothing. It holds records and versions only; all merging happens in Aoi (src/core/sync.ts).

create table if not exists public.sync_heads (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  version bigint not null default 0
);

create table if not exists public.sync_records (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null,          -- "tasks/<id>"
  record jsonb,               -- null once deleted, so other devices hear about it
  version bigint not null,    -- the push that last changed it
  primary key (user_id, key)
);
create index if not exists sync_records_version on public.sync_records (user_id, version);

-- Everyone signed in reaches their own rows and nobody else's. Without signing in, nothing is reachable.
alter table public.sync_heads enable row level security;
alter table public.sync_records enable row level security;
drop policy if exists "own rows" on public.sync_heads;
drop policy if exists "own rows" on public.sync_records;
create policy "own rows" on public.sync_heads for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on public.sync_records for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.sync_heads, public.sync_records from anon, public;
grant select, insert, update on public.sync_heads, public.sync_records to authenticated;

-- Everything that changed after a version. One statement, so the version and the records always belong together.
create or replace function public.sync_pull(since bigint) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'version', coalesce((select h.version from public.sync_heads h where h.user_id = (select auth.uid())), 0),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object('key', r.key, 'record', r.record))
      from public.sync_records r where r.user_id = (select auth.uid()) and r.version > since
    ), '[]'::jsonb)
  );
$$;

-- Saves changes as the next version, all or nothing. Null when another device pushed after `since`: fetch first, then retry.
create or replace function public.sync_push(since bigint, changes jsonb) returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  current_version bigint;
begin
  if me is null then raise exception 'Sign in first'; end if;
  insert into public.sync_heads (user_id) values (me) on conflict do nothing;
  select h.version into current_version from public.sync_heads h where h.user_id = me for update; -- one push at a time
  if current_version <> since then return null; end if;
  insert into public.sync_records (user_id, key, record, version)
    select me, c->>'key', nullif(c->'record', 'null'::jsonb), since + 1 from jsonb_array_elements(changes) c
    on conflict (user_id, key) do update set record = excluded.record, version = excluded.version;
  update public.sync_heads h set version = since + 1 where h.user_id = me;
  return since + 1;
end;
$$;

revoke all on function public.sync_pull(bigint), public.sync_push(bigint, jsonb) from anon, public;
grant execute on function public.sync_pull(bigint), public.sync_push(bigint, jsonb) to authenticated;

-- Deletes the account of whoever calls it, and with it every row above and below that belongs to it.
create or replace function public.delete_account() returns void
language sql volatile security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function public.delete_account() from anon, public;
grant execute on function public.delete_account() to authenticated;

-- The calendar link: one file with your events, for Google Calendar and other calendar apps to read.
-- The bucket is public, so anyone with a file's full address can read that file. The address can't be guessed, and
-- only you can list, add, change or delete the files in your own folder.
insert into storage.buckets (id, name, public) values ('calendar', 'calendar', true) on conflict (id) do nothing;
drop policy if exists "own calendar" on storage.objects;
create policy "own calendar" on storage.objects for all to authenticated
  using (bucket_id = 'calendar' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'calendar' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- The Google Calendar connection. Only the google-calendar function (supabase/functions) reads and writes these: the
-- key to Google never leaves the server. Aoi itself only sees how the connection is doing, through google_status.
create table if not exists public.google_links (
  user_id uuid primary key references auth.users on delete cascade,
  refresh_token text,         -- null once Google no longer accepts it
  calendar_id text,           -- the calendar Aoi made
  last_sent_at timestamptz,
  problem text,
  busy_until timestamptz      -- one send at a time
);
create table if not exists public.google_sent (
  user_id uuid not null references public.google_links on delete cascade,
  event_id text not null,
  content text not null,      -- the event as it was last sent, to send only what changed
  primary key (user_id, event_id)
);
alter table public.google_links enable row level security;
alter table public.google_sent enable row level security;
revoke all on public.google_links, public.google_sent from anon, authenticated, public;
grant select, insert, update, delete on public.google_links, public.google_sent to service_role;
grant select on public.sync_heads to service_role;

create or replace function public.google_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('connected', g.refresh_token is not null, 'lost', g.refresh_token is null, 'lastSentAt', g.last_sent_at, 'problem', g.problem)
     from public.google_links g where g.user_id = (select auth.uid())),
    '{"connected": false, "lost": false, "lastSentAt": null, "problem": null}'::jsonb
  );
$$;
revoke all on function public.google_status() from anon, public;
grant execute on function public.google_status() to authenticated;
