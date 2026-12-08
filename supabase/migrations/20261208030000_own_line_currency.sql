-- T15, the rest (12/7): your own cost in another currency. An own line keeps the amount as written
-- (CHF 128.40) beside its dollars at the day's rate, like a one bill's cost (C33). Own lines are
-- never marked FX pending: a private one never enters Settle up, and one that covers others
-- (20261208010000) settles in its dollars, which whoever logged it can fix by re-logging in USD.
--
-- log_own_line gains two arguments that default to null, after p_for, so every call made so far
-- (four arguments, or five with p_for) still works and saves dollars as before.
drop function public.log_own_line(uuid, uuid, int, boolean, uuid[]);
create function public.log_own_line(
  p_item uuid, p_traveler uuid, p_cents int, p_with_points boolean default false, p_for uuid[] default null,
  p_currency text default null, p_foreign_cents int default null
) returns public.item_status language plpgsql security definer set search_path = '' as $$
declare
  i record;
  v_user uuid;
  v_self boolean;
  v_line uuid;
  v_entered_by uuid;
  v_for uuid[];
  v_who uuid;
  v_n int;
  v_k int := 0;
  v_name text;
  v_currency text := nullif(upper(trim(coalesce(p_currency, ''))), '');
  v_foreign int := p_foreign_cents;
begin
  select * into i from public.items where id = p_item;
  if not found or not private.is_trip_member(i.trip_id) then
    raise exception 'That plan is gone' using errcode = 'P0002';
  end if;
  select user_id into v_user from public.travelers where id = p_traveler and trip_id = i.trip_id;
  if not found then raise exception 'Pick someone on the trip' using errcode = '22023'; end if;
  v_self := v_user is not null and v_user = auth.uid();
  if not (v_self or private.is_trip_owner(i.trip_id)) then
    raise exception 'You can log your own cost; owners can log anyone''s' using errcode = '42501';
  end if;
  if i.pay_mode <> 'own' then
    raise exception 'This plan is one bill, split. Switch it to everyone pays their own first' using errcode = '22023';
  end if;
  if p_cents is null or p_cents < 0 or p_cents > 100000000 then
    raise exception 'Enter the cost' using errcode = '22023';
  end if;
  -- The amount as written in another currency (T15); dollars clear it.
  if v_currency = 'USD' then v_currency := null; end if;
  if v_currency is null then v_foreign := null;
  elsif v_currency !~ '^[A-Z]{3}$' or v_foreign is null or v_foreign < 0 or v_foreign > 100000000 then
    raise exception 'Pick a currency and the amount in it' using errcode = '22023';
  end if;

  -- Who else it covered: on the trip, not the buyer, each once.
  select coalesce(array_agg(distinct f), '{}') into v_for from unnest(coalesce(p_for, '{}'::uuid[])) f where f <> p_traveler;
  if cardinality(v_for) > 0 then
    if coalesce(p_with_points, false) then
      raise exception 'Points stay on your own line. Untick Paid with points to cover others' using errcode = '22023';
    end if;
    if p_cents = 0 then
      raise exception 'Enter what it cost, so it can be split with the people it covered' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(v_for) f where not exists (select 1 from public.travelers t where t.id = f and t.trip_id = i.trip_id)) then
      raise exception 'Pick people on the trip' using errcode = '22023';
    end if;
  end if;

  -- The buyer can't be covered by someone else's line already.
  select t.name into v_name
    from public.expenses e join public.expense_shares s on s.expense_id = e.id join public.travelers t on t.id = e.paid_by
   where e.item_id = p_item and e.own and s.traveler_id = p_traveler and e.paid_by <> p_traveler
   limit 1;
  if found then
    raise exception '% already covered this one. Ask them to take you off it first', v_name using errcode = '23505';
  end if;
  -- Nor can anyone it covers have a line of their own, or be on another buyer's.
  select t.name into v_name
    from public.expenses e join public.expense_shares s on s.expense_id = e.id join public.travelers t on t.id = s.traveler_id
   where e.item_id = p_item and e.own and e.paid_by <> p_traveler and s.traveler_id = any (v_for)
   limit 1;
  if found then
    raise exception '% is already booked on this plan', v_name using errcode = '23505';
  end if;

  select id, created_by into v_line, v_entered_by
    from public.expenses where item_id = p_item and own and paid_by = p_traveler;
  if found then
    if not v_self and v_entered_by is distinct from auth.uid() then
      raise exception 'They logged this one themselves, so only they can change it' using errcode = '42501';
    end if;
    update public.expenses
       set total_cents = p_cents, with_points = coalesce(p_with_points, false), created_by = auth.uid(),
           description = i.title, day = i.day, covers_others = cardinality(v_for) > 0,
           currency = v_currency, foreign_cents = v_foreign, fx_pending = false
     where id = v_line;
    delete from public.expense_shares where expense_id = v_line;
  else
    insert into public.expenses (trip_id, item_id, description, day, total_cents, paid_by, split_mode, own, with_points, covers_others, created_by, currency, foreign_cents)
    values (i.trip_id, p_item, i.title, i.day, p_cents, p_traveler, 'even', true, coalesce(p_with_points, false), cardinality(v_for) > 0, auth.uid(), v_currency, v_foreign)
    returning id into v_line;
  end if;

  -- Even split in whole cents: the buyer first, then the others in trip order; the leftover cents go
  -- to the first in that order, so the parts add back to the total.
  v_n := 1 + cardinality(v_for);
  for v_who in
    select x.id from (
      select p_traveler as id, 0 as o, null::timestamptz as at
      union all
      select t.id, 1, t.created_at from public.travelers t where t.id = any (v_for)
    ) x order by x.o, x.at, x.id
  loop
    insert into public.expense_shares (expense_id, traveler_id, amount_cents)
    values (v_line, v_who, p_cents / v_n + case when v_k < p_cents % v_n then 1 else 0 end);
    v_k := v_k + 1;
  end loop;

  -- Logging a cost means everyone it covers is going.
  insert into public.item_people (item_id, traveler_id, going)
  select p_item, w, true from unnest(array_prepend(p_traveler, v_for)) w
  on conflict (item_id, traveler_id) do update set going = true;
  return private.sync_own_status(p_item);
end $$;

revoke execute on function public.log_own_line(uuid, uuid, int, boolean, uuid[], text, int) from public, anon;
grant execute on function public.log_own_line(uuid, uuid, int, boolean, uuid[], text, int) to authenticated;
