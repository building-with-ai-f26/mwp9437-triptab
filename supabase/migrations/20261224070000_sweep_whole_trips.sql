-- The test-account cleanup (20261130180000) takes at most 500 accounts at a time. On 12/24 that cut fell
-- between two test accounts on one trip: the owner was to go and the other stay, so keep_an_owner
-- refused, the cleanup failed whole, and so did every build's live tests. Same function, same callers
-- (test accounts only), with one new step: such an account now waits for a later run.
create or replace function public.sweep_test_accounts() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_doomed uuid[];
  v_keep uuid[];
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

  -- An account waits for a later run when clearing it would leave a trip with people but no owner.
  -- Each pass only shrinks the list, so this ends.
  loop
    select coalesce(array_agg(distinct o.user_id), '{}') into v_keep
    from public.travelers o
    where o.role = 'owner' and o.user_id = any (v_doomed)
      and not exists (
        select 1 from public.travelers s
        where s.trip_id = o.trip_id and s.role = 'owner' and s.user_id is not null and not (s.user_id = any (v_doomed)))
      and exists (
        select 1 from public.trips t
        where t.id = o.trip_id
          and ((t.created_by is not null and not (t.created_by = any (v_doomed)))
               or exists (
                 select 1 from public.travelers p
                 where p.trip_id = t.id and p.user_id is not null and not (p.user_id = any (v_doomed)))));
    exit when cardinality(v_keep) = 0;
    select coalesce(array_agg(d), '{}') into v_doomed from unnest(v_doomed) d where not (d = any (v_keep));
  end loop;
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
