-- How many trips, plans and to-dos one account can make (Build 3 feedback, SECURITY.md section 8
-- item 2). The 11/22 audit put 1,100 to-dos in with one request: nothing limited how many rows a
-- signed-in person could write. Each cap is counted in the database (AGENTS.md rule 11), under a
-- per-account lock so requests sent at the same moment can't each slip under it.
--
-- The limits sit far above real use. Production on 11/30, the busiest account: 4 trips, 28 plans,
-- 11 to-dos; the most in one day: 1 trip, 10 plans, 4 to-dos.
--
--   trips:    20 a day, 100 kept
--   plans:   500 a day, 2,000 kept
--   to-dos:  300 a day, 1,000 kept
--
-- "Kept" counts what the account made that still exists, so deleting frees room; "a day" is the
-- last 24 hours, and counts only rows still there (deleting and re-adding is still bounded by the
-- kept cap). Rows the server writes with no signed-in person (auth.uid() null) are not capped here:
-- those come from Edge Functions that have their own limits.

create index if not exists trips_created_by_idx on public.trips (created_by, created_at);
create index if not exists items_created_by_idx on public.items (created_by, created_at);
create index if not exists action_items_created_by_idx on public.action_items (created_by, created_at);

create function private.cap_account_writes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_day int;
  v_kept int;
  v_day_cap int;
  v_kept_cap int;
  v_what text;
begin
  if v_uid is null then return new; end if;
  -- One account's inserts take turns, so a burst can't overshoot (SECURITY.md section 8 item 1).
  perform pg_advisory_xact_lock(hashtextextended('triptab-write-cap:' || v_uid::text, 0));

  if tg_table_name = 'trips' then
    v_what := 'trips'; v_day_cap := 20; v_kept_cap := 100;
    select count(*) filter (where created_at > now() - interval '24 hours'), count(*)
      into v_day, v_kept from public.trips where created_by = v_uid;
  elsif tg_table_name = 'items' then
    v_what := 'plans'; v_day_cap := 500; v_kept_cap := 2000;
    select count(*) filter (where created_at > now() - interval '24 hours'), count(*)
      into v_day, v_kept from public.items where created_by = v_uid;
  else
    v_what := 'to-dos'; v_day_cap := 300; v_kept_cap := 1000;
    select count(*) filter (where created_at > now() - interval '24 hours'), count(*)
      into v_day, v_kept from public.action_items where created_by = v_uid;
  end if;

  if v_day >= v_day_cap then
    raise exception 'TripTab allows % new % a day per account. Try again tomorrow.', v_day_cap, v_what
      using errcode = 'P0001';
  end if;
  if v_kept >= v_kept_cap then
    raise exception 'TripTab allows % % per account. Delete some to add more.', to_char(v_kept_cap, 'FM9,999'), v_what
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function private.cap_account_writes() from public, anon, authenticated;

create trigger trips_cap_account_writes before insert on public.trips
for each row execute function private.cap_account_writes();
create trigger items_cap_account_writes before insert on public.items
for each row execute function private.cap_account_writes();
create trigger action_items_cap_account_writes before insert on public.action_items
for each row execute function private.cap_account_writes();
