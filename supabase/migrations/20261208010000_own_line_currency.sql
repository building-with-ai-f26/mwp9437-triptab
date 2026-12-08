-- T15, the rest (12/7): your own cost in another currency. An own line keeps the amount as written
-- (EUR 120.00) beside its dollars at the day's rate, like a one bill's cost (C33). Own lines never
-- enter Settle up, so they're never marked FX pending; whoever logged it can fix the dollars by
-- typing them in USD. Same rules as before for who can log what.
--
-- A six-argument version sits beside the old four-argument one, which now hands over to it in
-- dollars, so a build that still calls it with four keeps working. The new one has no defaults,
-- so a call is never ambiguous between the two.
create function public.log_own_line(
  p_item uuid, p_traveler uuid, p_cents int, p_with_points boolean,
  p_currency text, p_foreign_cents int
)
returns public.item_status language plpgsql security definer set search_path = '' as $$
declare
  i record;
  v_user uuid;
  v_self boolean;
  v_line uuid;
  v_entered_by uuid;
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
  if v_currency = 'USD' then v_currency := null; v_foreign := null; end if;
  if v_currency is null then v_foreign := null;
  elsif v_currency !~ '^[A-Z]{3}$' or v_foreign is null or v_foreign < 0 or v_foreign > 100000000 then
    raise exception 'Pick a currency and the amount in it' using errcode = '22023';
  end if;

  select id, created_by into v_line, v_entered_by
    from public.expenses where item_id = p_item and own and paid_by = p_traveler;
  if found then
    if not v_self and v_entered_by is distinct from auth.uid() then
      raise exception 'They logged this one themselves, so only they can change it' using errcode = '42501';
    end if;
    update public.expenses
       set total_cents = p_cents, with_points = coalesce(p_with_points, false), created_by = auth.uid(),
           description = i.title, day = i.day, currency = v_currency, foreign_cents = v_foreign, fx_pending = false
     where id = v_line;
    delete from public.expense_shares where expense_id = v_line;
  else
    insert into public.expenses (trip_id, item_id, description, day, total_cents, paid_by, split_mode, own, with_points, created_by, currency, foreign_cents)
    values (i.trip_id, p_item, i.title, i.day, p_cents, p_traveler, 'even', true, coalesce(p_with_points, false), auth.uid(), v_currency, v_foreign)
    returning id into v_line;
  end if;
  insert into public.expense_shares (expense_id, traveler_id, amount_cents) values (v_line, p_traveler, p_cents);

  -- Logging your cost means you're going.
  insert into public.item_people (item_id, traveler_id, going) values (p_item, p_traveler, true)
  on conflict (item_id, traveler_id) do update set going = true;
  return private.sync_own_status(p_item);
end $$;

revoke execute on function public.log_own_line(uuid, uuid, int, boolean, text, int) from public, anon;
grant execute on function public.log_own_line(uuid, uuid, int, boolean, text, int) to authenticated;

create or replace function public.log_own_line(p_item uuid, p_traveler uuid, p_cents int, p_with_points boolean default false)
returns public.item_status language sql security definer set search_path = '' as $$
  select public.log_own_line(p_item, p_traveler, p_cents, p_with_points, null::text, null::int);
$$;
