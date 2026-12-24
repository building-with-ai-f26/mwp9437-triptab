-- TripTab: who can undo a wrong payment, charge or claimed name (Mike's yes to all four, 12/24, from
-- the 12/23 pressure test of payments and balances).
--   1. Someone named in a payment can remove it. A false "Vic paid Mike $500" used to stand until an
--      Owner or Vic took it back.
--   2. An Owner can clear any cost on an "everyone pays their own" plan that charges other people. A
--      price someone logged for only themselves stays theirs.
--   3. Someone taken off a trip can't change, delete or restore its payments and costs any more, and
--      someone who's no longer an Owner can't restore the plans and costs they deleted as one.
--   4. An Owner can free a spot the wrong person claimed (free_spot): that account loses the trip,
--      and the spot, with its costs, waits for the right person.

create function private.can_remove_payment(p_trip uuid, p_created_by uuid, p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_trip_owner(p_trip)
      or (private.is_trip_member(p_trip)
          and (p_created_by = (select auth.uid()) or private.is_my_traveler(p_from) or private.is_my_traveler(p_to)))
$$;
revoke all on function private.can_remove_payment(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function private.can_remove_payment(uuid, uuid, uuid, uuid) to authenticated;

drop policy "remove a payment you recorded, or any as an owner" on public.payments;
create policy "remove a payment you recorded or are in, or any as an owner" on public.payments for delete to authenticated
  using (private.can_remove_payment(trip_id, created_by, from_traveler, to_traveler));

-- Editing stays with whoever recorded it, or an Owner; they have to be on the trip still.
drop policy "edit a payment you recorded, or any as an owner" on public.payments;
create policy "edit a payment you recorded, or any as an owner" on public.payments for update to authenticated
  using (private.is_trip_owner(trip_id) or (private.is_trip_member(trip_id) and created_by = (select auth.uid())))
  with check (
    private.is_trip_member(trip_id)
    and private.on_trip(trip_id, from_traveler) and private.on_trip(trip_id, to_traveler)
    and (private.is_trip_owner(trip_id) or private.is_my_traveler(from_traveler) or private.is_my_traveler(to_traveler))
  );

-- As before, with the payment rule above.
create or replace function public.trash_delete(p_kind text, p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_table regclass;
  v_trip uuid;
  v_label text;
  v_detail text;
  v_ok boolean := false;
  v_root jsonb;
  v_rows jsonb;
  v_relinks jsonb := '[]'::jsonb;
  v_owners uuid[];
  v_name text;
  v_trash uuid;
  r record;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  if p_kind = 'trip' then
    v_table := 'public.trips';
    select t.id, t.name, t.start_date, t.end_date into r from public.trips t where t.id = p_id;
    if found then
      v_trip := r.id;
      v_label := r.name;
      v_detail := to_char(r.start_date, 'Mon FMDD') || ' to ' || to_char(r.end_date, 'Mon FMDD, YYYY');
      v_ok := private.is_trip_owner(r.id);
    end if;
  elsif p_kind = 'plan' then
    v_table := 'public.items';
    select i.trip_id, i.title, i.day into r from public.items i where i.id = p_id;
    if found then
      v_trip := r.trip_id;
      v_label := r.title;
      v_detail := to_char(r.day, 'Dy Mon FMDD');
      v_ok := private.is_trip_owner(r.trip_id);
    end if;
  elsif p_kind = 'payment' then
    v_table := 'public.payments';
    select p.trip_id, p.created_by, p.from_traveler, p.to_traveler, p.amount_cents, f.name as from_name, t.name as to_name into r
      from public.payments p
      left join public.travelers f on f.id = p.from_traveler
      left join public.travelers t on t.id = p.to_traveler
     where p.id = p_id;
    if found then
      v_trip := r.trip_id;
      v_label := coalesce(r.from_name, 'Someone') || ' paid ' || coalesce(r.to_name, 'someone');
      v_detail := '$' || to_char(r.amount_cents / 100.0, 'FM999,999,990.00');
      v_ok := private.can_remove_payment(r.trip_id, r.created_by, r.from_traveler, r.to_traveler);
    end if;
  elsif p_kind = 'expense' then
    v_table := 'public.expenses';
    select e.trip_id, e.description, e.total_cents as amount_cents into r from public.expenses e where e.id = p_id and e.item_id is null;
    if found then
      v_trip := r.trip_id;
      v_label := r.description;
      v_detail := '$' || to_char(r.amount_cents / 100.0, 'FM999,999,990.00');
      v_ok := private.is_trip_owner(r.trip_id);
    end if;
  else
    raise exception 'Can''t delete that.' using errcode = '22023';
  end if;

  if v_trip is null then
    raise exception 'It''s already gone.' using errcode = 'P0002';
  end if;
  if not v_ok then
    raise exception 'Only the trip''s owners can do that.' using errcode = '42501';
  end if;

  execute format('select to_jsonb(x) from %s x where x.id = $1', v_table) into v_root using p_id;
  v_rows := jsonb_build_array(jsonb_build_object('t', v_table::text, 'rows', jsonb_build_array(v_root)));
  select c.p_rows, c.p_relinks into v_rows, v_relinks
    from private.trash_collect(v_table, array[p_id::text], 1, v_rows, v_relinks) c;

  select coalesce(array_agg(distinct t.user_id), '{}') into v_owners
    from public.travelers t where t.trip_id = v_trip and t.role = 'owner' and t.user_id is not null;
  select t.name into v_name from public.travelers t where t.trip_id = v_trip and t.user_id = v_uid limit 1;

  insert into public.trash (kind, trip_id, row_id, label, detail, deleted_by, deleted_by_name, owners, rows, relinks)
  values (p_kind, v_trip, p_id, coalesce(nullif(v_label, ''), 'Untitled'), v_detail, v_uid, v_name, v_owners, v_rows, v_relinks)
  returning id into v_trash;

  execute format('delete from %s where id = $1', v_table) using p_id;

  delete from public.trash where deleted_at < now() - interval '30 days';
  return v_trash;
end $$;

-- Plans and costs: Owners. A payment: Owners, or whoever deleted it, while they're on the trip. A
-- deleted trip: whoever was an Owner then, as before.
create or replace function private.can_use_trash(p_kind text, p_trip uuid, p_owners uuid[], p_deleted_by uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then false
    when p_kind = 'trip' then (select auth.uid()) = any(p_owners) or (select auth.uid()) = p_deleted_by
    else exists (select 1 from public.trips where id = p_trip)
         and (private.is_trip_owner(p_trip)
              or (p_kind = 'payment' and private.is_trip_member(p_trip) and (select auth.uid()) = p_deleted_by))
  end
$$;

create or replace function public.clear_own_line(p_item uuid, p_traveler uuid)
 RETURNS item_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  i record;
  v_user uuid;
  v_self boolean;
  v_line uuid;
  v_entered_by uuid;
  v_covers boolean;
begin
  select * into i from public.items where id = p_item;
  if not found or not private.is_trip_member(i.trip_id) then
    raise exception 'That plan is gone' using errcode = 'P0002';
  end if;
  select user_id into v_user from public.travelers where id = p_traveler and trip_id = i.trip_id;
  if not found then raise exception 'Pick someone on the trip' using errcode = '22023'; end if;
  v_self := v_user is not null and v_user = auth.uid();
  select id, created_by, covers_others into v_line, v_entered_by, v_covers
    from public.expenses where item_id = p_item and own and paid_by = p_traveler;
  if not found then raise exception 'Nothing is logged for them on this plan' using errcode = 'P0002'; end if;
  -- An Owner clears what they entered, and any line that charges other people (12/24).
  if not (v_self or (private.is_trip_owner(i.trip_id) and (v_covers or v_entered_by is not distinct from auth.uid()))) then
    raise exception 'They logged this one themselves, so only they can change it' using errcode = '42501';
  end if;
  delete from public.expenses where id = v_line;
  return private.sync_own_status(p_item);
end $function$;

create function public.free_spot(p_traveler uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.travelers;
  v_phone text;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into t from public.travelers where id = p_traveler for update;
  if t.id is null or not private.is_trip_owner(t.trip_id) then
    raise exception 'Only the trip''s owners can do that' using errcode = '42501';
  end if;
  if t.user_id is null then raise exception 'Nobody has joined as % yet', t.name using errcode = '22023'; end if;
  if t.user_id = (select auth.uid()) then raise exception 'That''s your own spot' using errcode = '22023'; end if;
  select phone into v_phone from public.profiles where user_id = t.user_id;
  -- The lock goes with the account that set it, then how to pay it: money for this spot must not go
  -- to whoever claimed it by mistake.
  update public.travelers set user_id = null, claimed_at = null, pay_locked = false where id = t.id;
  update public.travelers
     set venmo = null, zelle = null, phone = case when t.pay_locked or phone = v_phone then null else phone end
   where id = t.id;
end $$;
revoke execute on function public.free_spot(uuid) from public, anon;
grant execute on function public.free_spot(uuid) to authenticated;
