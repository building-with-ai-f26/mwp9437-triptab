-- Packing list and local tips (the vision's "Help along the way", Build 4 scope; built 12/6 when
-- Mike noticed it was still missing). Additive only: three new tables, nothing existing changes.
--
-- packing_items: the trip's one packing list. Each line is for everyone ("Ski socks": each person
-- packs their own) or one for the group ("Speaker": somebody brings it). Owners add and remove
-- lines, by hand or from the AI's suggestions, as they change the rest of the trip.
-- packing_marks: your own tick on a line. On an everyone line it means you packed it; on a group
-- line, that you're bringing it, so the others see who is. Anyone on the trip ticks their own,
-- Viewers included; nobody ticks for someone else (AGENTS.md rule 10: both ids checked together).
-- trip_tips: the local tips the trip-guide Edge Function wrote (getting around, tipping, a few words
-- of the language, typical weather), one row a trip. Only the function writes it, after its Owner
-- check and the AI caps; the people on the trip read it.

create table public.packing_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 80),
  category text not null default 'other' check (category in ('clothes', 'gear', 'documents', 'toiletries', 'other')),
  shared boolean not null default false,
  ai boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index packing_items_trip on public.packing_items (trip_id, created_at);

-- A list is a list, not a store: 150 lines a trip at most (counted in the database, rule 11).
create function private.cap_packing_items() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('triptab-packing:' || new.trip_id::text, 0));
  if (select count(*) from public.packing_items where trip_id = new.trip_id) >= 150 then
    raise exception 'A packing list holds 150 things at most. Remove some first.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger packing_items_cap before insert on public.packing_items
  for each row execute function private.cap_packing_items();

create table public.packing_marks (
  item_id uuid not null references public.packing_items (id) on delete cascade,
  traveler_id uuid not null references public.travelers (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item_id, traveler_id)
);
create index packing_marks_traveler on public.packing_marks (traveler_id);

create function private.can_pack(p_item uuid, p_traveler uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.packing_items i
      join public.travelers t on t.trip_id = i.trip_id
     where i.id = p_item and t.id = p_traveler and t.user_id = (select auth.uid())
  )
$$;
revoke execute on function private.can_pack(uuid, uuid) from public, anon;
grant execute on function private.can_pack(uuid, uuid) to authenticated;

create function private.trip_of_packing_item(p_item uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select trip_id from public.packing_items where id = p_item
$$;
revoke execute on function private.trip_of_packing_item(uuid) from public, anon;
grant execute on function private.trip_of_packing_item(uuid) to authenticated;

create table public.trip_tips (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  tips jsonb not null,
  made_by uuid references auth.users (id) on delete set null,
  made_at timestamptz not null default now()
);

alter table public.packing_items enable row level security;
create policy "members read the packing list" on public.packing_items for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "owners add to the packing list" on public.packing_items for insert to authenticated
  with check (private.is_trip_owner(trip_id));
create policy "owners change the packing list" on public.packing_items for update to authenticated
  using (private.is_trip_owner(trip_id)) with check (private.is_trip_owner(trip_id));
create policy "owners remove from the packing list" on public.packing_items for delete to authenticated
  using (private.is_trip_owner(trip_id));
revoke all on public.packing_items from anon, authenticated;
grant select, insert, delete on public.packing_items to authenticated;
grant update (text, category, shared) on public.packing_items to authenticated;

alter table public.packing_marks enable row level security;
create policy "members read packing ticks" on public.packing_marks for select to authenticated
  using (private.is_trip_member(private.trip_of_packing_item(item_id)));
create policy "tick your own" on public.packing_marks for insert to authenticated
  with check (private.can_pack(item_id, traveler_id));
create policy "untick your own" on public.packing_marks for delete to authenticated
  using (private.can_pack(item_id, traveler_id));
revoke all on public.packing_marks from anon, authenticated;
grant select, insert, delete on public.packing_marks to authenticated;

alter table public.trip_tips enable row level security;
create policy "members read the tips" on public.trip_tips for select to authenticated
  using (private.is_trip_member(trip_id));
revoke all on public.trip_tips from anon, authenticated;
grant select on public.trip_tips to authenticated;
