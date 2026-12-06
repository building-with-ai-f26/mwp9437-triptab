-- Personal packing lists (Mike's call, 12/6 evening): the packing list is each person's own, not
-- one list for the group ("I'm not going to tick off that I'm packing boxers for the group"). Group
-- things stay apart, and anyone can suggest one of their own lines to everyone else. Additive: two
-- columns, a check, and the rules below; the tables are from earlier the same day.
--
-- A packing line is one of three kinds:
--   personal    traveler_id set: on that person's own list. Only they see it, tick it or change it.
--   group       shared true: one for the group (a speaker). Owners add them; anyone ticks "I'm
--               bringing it".
--   suggestion  neither: suggested to everyone, by a person (suggested_by) or by the AI (no one,
--               added by the Owner who kept it). Each person adds it to their own list (a personal
--               copy) or says no thanks (their tick on it), and it leaves their view either way.

alter table public.packing_items
  add column traveler_id uuid references public.travelers (id) on delete cascade,
  add column suggested_by uuid references public.travelers (id) on delete set null;
alter table public.packing_items
  add constraint packing_items_kind check (not (shared and traveler_id is not null));
create index packing_items_traveler on public.packing_items (traveler_id);

-- Your own spot on this trip (AGENTS.md rule 10: the spot and the trip are checked together).
create function private.is_my_spot(p_trip uuid, p_traveler uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_traveler is not null and exists (
    select 1 from public.travelers t where t.id = p_traveler and t.trip_id = p_trip and t.user_id = (select auth.uid())
  )
$$;
revoke execute on function private.is_my_spot(uuid, uuid) from public, anon;
grant execute on function private.is_my_spot(uuid, uuid) to authenticated;

-- Who may write a line of each kind.
create function private.packing_line_ok(p_trip uuid, p_traveler uuid, p_suggested_by uuid, p_shared boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_traveler is not null then p_suggested_by is null and private.is_my_spot(p_trip, p_traveler)
    when p_shared then p_suggested_by is null and private.is_trip_owner(p_trip)
    when p_suggested_by is not null then private.is_my_spot(p_trip, p_suggested_by)
    else private.is_trip_owner(p_trip)
  end
$$;
revoke execute on function private.packing_line_ok(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function private.packing_line_ok(uuid, uuid, uuid, boolean) to authenticated;

drop policy "members read the packing list" on public.packing_items;
drop policy "owners add to the packing list" on public.packing_items;
drop policy "owners change the packing list" on public.packing_items;
drop policy "owners remove from the packing list" on public.packing_items;

create policy "members read group lines, suggestions and their own" on public.packing_items for select to authenticated
  using (private.is_trip_member(trip_id) and (traveler_id is null or private.is_my_spot(trip_id, traveler_id)));
create policy "add a line you may add" on public.packing_items for insert to authenticated
  with check (private.packing_line_ok(trip_id, traveler_id, suggested_by, shared));
create policy "change a line you may change" on public.packing_items for update to authenticated
  using (
    case when traveler_id is not null then private.is_my_spot(trip_id, traveler_id)
         else private.is_trip_owner(trip_id) or private.is_my_spot(trip_id, suggested_by) end
  )
  with check (private.packing_line_ok(trip_id, traveler_id, suggested_by, shared));
create policy "remove a line you may remove" on public.packing_items for delete to authenticated
  using (
    case when traveler_id is not null then private.is_my_spot(trip_id, traveler_id)
         else private.is_trip_owner(trip_id) or private.is_my_spot(trip_id, suggested_by) end
  );

-- A tick is yours, on a line on your trip that isn't someone else's own.
create or replace function private.can_pack(p_item uuid, p_traveler uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.packing_items i
      join public.travelers t on t.trip_id = i.trip_id
     where i.id = p_item and t.id = p_traveler and t.user_id = (select auth.uid())
       and (i.traveler_id is null or i.traveler_id = t.id)
  )
$$;

-- Everyone's own lists share the trip's cap, so it grows: 600 lines a trip.
create or replace function private.cap_packing_items() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('triptab-packing:' || new.trip_id::text, 0));
  if (select count(*) from public.packing_items where trip_id = new.trip_id) >= 600 then
    raise exception 'This trip''s packing lists hold 600 things at most. Remove some first.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
