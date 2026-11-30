-- Test accounts clear themselves (11/30). On 11/30 Supabase warned that TripTab dev was using up its
-- Disk IO budget. The cause was the test suites: every live database run signs up about 66 throwaway
-- accounts (rls-<run>-<who>@example.com), every Playwright flow a few more (demo-<run>-<who>@example.com),
-- and none were ever deleted. Each run happens up to four times a commit (GitHub and Cloudflare, on
-- the pull request and again on main), so dev had 22,600 test accounts, two thirds of its disk, and
-- each sign-up writes about ten rows across Auth's tables.
--
-- sweep_test_accounts() deletes up to 500 test accounts more than an hour old, oldest first, with
-- every trip no real person is on (the same rules as the 11/19 clean-up, C18), and returns how many
-- it deleted. Only a signed-in test account can call it, and it only ever touches @example.com
-- accounts, which are never real people (C18): production has none, and its sign-up can't confirm
-- one. The hour keeps a run that is still going safe from another run's sweep. The live tests call
-- it once at the end of each run (app/src/test/sweep.ts), so the accounts they made are cleared by
-- the next run.

create function public.sweep_test_accounts() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_doomed uuid[];
begin
  select email into v_email from auth.users where id = (select auth.uid());
  if v_email is null or v_email not ilike '%@example.com' then
    raise exception 'Only a test account can clear test accounts' using errcode = '42501';
  end if;

  select coalesce(array_agg(id), '{}') into v_doomed from (
    select id from auth.users
    where email ilike '%@example.com' and created_at < now() - interval '1 hour'
    order by created_at
    limit 500
  ) d;
  if cardinality(v_doomed) = 0 then return 0; end if;

  -- Trips one of these accounts made or is on, when no other account made it or is on it.
  -- Expenses go with each trip (trips_delete_expenses), the rest by cascade.
  delete from public.trips t
  where (t.created_by = any (v_doomed)
         or exists (select 1 from public.travelers tr where tr.trip_id = t.id and tr.user_id = any (v_doomed)))
    and (t.created_by is null or t.created_by = any (v_doomed))
    and not exists (
      select 1 from public.travelers tr
      where tr.trip_id = t.id and tr.user_id is not null and not (tr.user_id = any (v_doomed)));

  -- Their sign-up log, then the accounts (sessions, sign-ins, email checks and the rest go with them).
  delete from public.account_events where user_id = any (v_doomed);
  delete from auth.users where id = any (v_doomed);
  return cardinality(v_doomed);
end;
$$;

revoke execute on function public.sweep_test_accounts() from public, anon;
grant execute on function public.sweep_test_accounts() to authenticated;
