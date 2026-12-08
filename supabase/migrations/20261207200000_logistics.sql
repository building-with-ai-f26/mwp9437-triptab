-- Logistics (Mike's ask, 12/7): when everyone can go, and where the group stays. Additive only:
-- five new tables, nothing existing changes.
--
-- date_polls: an Owner's question "when can everyone go?": the window of days to pick from and how
-- many nights the trip should be. One a trip.
-- availability: each person's own answer, the days in the window they can go. One row a person, so
-- "answered, and can't make any of it" (an empty list) differs from "hasn't answered" (no row).
-- lodging_options: places the group might stay, such as an Airbnb link with its title, photo and
-- price. Anyone on the trip adds one, Viewers included (the friend's group chat use case); the person
-- who added it or an Owner changes or removes it. An Owner books one: it becomes the trip's stay plan
-- (an ordinary plan, made with the Owner's own rights) and the option remembers which plan.
-- lodging_votes: your own yes, maybe or no on an option.
-- lodging_comments: your own comment on an option, one a person an option (it can be edited).
--
-- Who can do what: the people on a trip read all of it; strangers see nothing; nobody answers,
-- votes or comments as someone else, an Owner included (AGENTS.md rule 10: a traveler id and the
-- trip or option it acts on are checked to go together).

create table public.date_polls (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  from_day date not null,
  to_day date not null,
  nights int not null check (nights between 1 and 30),
  updated_at timestamptz not null default now(),
  check (to_day >= from_day),
  check (to_day - from_day <= 183)
);

create table public.availability (
  traveler_id uuid primary key references public.travelers (id) on delete cascade,
  trip_id uuid not null references public.trips (id) on delete cascade,
  days date[] not null default '{}' check (cardinality(days) <= 184),
  updated_at timestamptz not null default now()
);
create index availability_trip on public.availability (trip_id);

create table public.lodging_options (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  url text check (url is null or (char_length(url) <= 2000 and url ~* '^https?://')),
  photo_url text check (photo_url is null or (char_length(photo_url) <= 2000 and photo_url ~* '^https://')),
  price_cents bigint check (price_cents is null or price_cents between 0 and 100000000),
  price_basis text not null default 'total' check (price_basis in ('total', 'night', 'person')),
  notes text check (notes is null or char_length(notes) <= 500),
  added_by uuid references public.travelers (id) on delete set null,
  booked_item uuid references public.items (id) on delete set null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index lodging_options_trip on public.lodging_options (trip_id, created_at);

-- Options to choose between, not a listings site: 40 a trip (counted in the database, rule 11,
-- under a lock so a burst can't overshoot).
create function private.cap_lodging_options() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('triptab-lodging:' || new.trip_id::text, 0));
  if (select count(*) from public.lodging_options where trip_id = new.trip_id) >= 40 then
    raise exception 'A trip holds 40 places to stay at most. Remove some first.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function private.cap_lodging_options() from public, anon, authenticated;
create trigger lodging_options_cap before insert on public.lodging_options
  for each row execute function private.cap_lodging_options();

create table public.lodging_votes (
  option_id uuid not null references public.lodging_options (id) on delete cascade,
  traveler_id uuid not null references public.travelers (id) on delete cascade,
  vote text not null check (vote in ('yes', 'maybe', 'no')),
  updated_at timestamptz not null default now(),
  primary key (option_id, traveler_id)
);
create index lodging_votes_traveler on public.lodging_votes (traveler_id);

create table public.lodging_comments (
  option_id uuid not null references public.lodging_options (id) on delete cascade,
  traveler_id uuid not null references public.travelers (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  updated_at timestamptz not null default now(),
  primary key (option_id, traveler_id)
);
create index lodging_comments_traveler on public.lodging_comments (traveler_id);

create function private.trip_of_lodging(p_option uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select trip_id from public.lodging_options where id = p_option
$$;
revoke execute on function private.trip_of_lodging(uuid) from public, anon;
grant execute on function private.trip_of_lodging(uuid) to authenticated;

-- Your own spot, on the trip this option belongs to (rule 10).
create function private.can_weigh_in(p_option uuid, p_traveler uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.lodging_options o
      join public.travelers t on t.trip_id = o.trip_id
     where o.id = p_option and t.id = p_traveler and t.user_id = (select auth.uid())
  )
$$;
revoke execute on function private.can_weigh_in(uuid, uuid) from public, anon;
grant execute on function private.can_weigh_in(uuid, uuid) to authenticated;

-- The person who added an option (their own spot on its trip) or an Owner of the trip.
create function private.can_change_lodging(p_trip uuid, p_added_by uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_trip_owner(p_trip) or private.is_my_spot(p_trip, p_added_by)
$$;
revoke execute on function private.can_change_lodging(uuid, uuid) from public, anon;
grant execute on function private.can_change_lodging(uuid, uuid) to authenticated;

alter table public.date_polls enable row level security;
create policy "members read the date poll" on public.date_polls for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "owners set the date poll" on public.date_polls for insert to authenticated
  with check (private.is_trip_owner(trip_id));
create policy "owners change the date poll" on public.date_polls for update to authenticated
  using (private.is_trip_owner(trip_id)) with check (private.is_trip_owner(trip_id));
create policy "owners remove the date poll" on public.date_polls for delete to authenticated
  using (private.is_trip_owner(trip_id));
revoke all on public.date_polls from anon, authenticated;
grant select, insert, delete on public.date_polls to authenticated;
grant update (from_day, to_day, nights, updated_at) on public.date_polls to authenticated;

alter table public.availability enable row level security;
create policy "members read everyone's availability" on public.availability for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "answer for yourself" on public.availability for insert to authenticated
  with check (private.is_my_spot(trip_id, traveler_id));
create policy "change your own answer" on public.availability for update to authenticated
  using (private.is_my_spot(trip_id, traveler_id)) with check (private.is_my_spot(trip_id, traveler_id));
create policy "take back your own answer" on public.availability for delete to authenticated
  using (private.is_my_spot(trip_id, traveler_id));
revoke all on public.availability from anon, authenticated;
grant select, insert, delete on public.availability to authenticated;
grant update (days, updated_at) on public.availability to authenticated;

alter table public.lodging_options enable row level security;
create policy "members read places to stay" on public.lodging_options for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "add a place as yourself" on public.lodging_options for insert to authenticated
  with check (private.is_my_spot(trip_id, added_by) and booked_item is null);
create policy "change a place you added, or as an owner" on public.lodging_options for update to authenticated
  using (private.can_change_lodging(trip_id, added_by))
  with check (private.can_change_lodging(trip_id, added_by));
create policy "remove a place you added, or as an owner" on public.lodging_options for delete to authenticated
  using (private.can_change_lodging(trip_id, added_by));
revoke all on public.lodging_options from anon, authenticated;
grant select, insert, delete on public.lodging_options to authenticated;
grant update (title, url, photo_url, price_cents, price_basis, notes, booked_item) on public.lodging_options to authenticated;

-- Booking is an Owner's step: a person who added an option may edit it, but only an Owner sets or
-- clears which plan it became, and only a plan on the same trip (rule 10).
create function private.guard_booked_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.booked_item is distinct from old.booked_item then
    if not private.is_trip_owner(new.trip_id) then
      raise exception 'Only the trip''s owners can book a place.' using errcode = '42501';
    end if;
    if new.booked_item is not null and not exists (
      select 1 from public.items i where i.id = new.booked_item and i.trip_id = new.trip_id
    ) then
      raise exception 'That plan isn''t on this trip.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.guard_booked_item() from public, anon, authenticated;
create trigger lodging_options_guard_booked before update on public.lodging_options
  for each row execute function private.guard_booked_item();

alter table public.lodging_votes enable row level security;
create policy "members read votes on places" on public.lodging_votes for select to authenticated
  using (private.is_trip_member(private.trip_of_lodging(option_id)));
create policy "vote as yourself" on public.lodging_votes for insert to authenticated
  with check (private.can_weigh_in(option_id, traveler_id));
create policy "change your own vote" on public.lodging_votes for update to authenticated
  using (private.can_weigh_in(option_id, traveler_id)) with check (private.can_weigh_in(option_id, traveler_id));
create policy "take back your own vote" on public.lodging_votes for delete to authenticated
  using (private.can_weigh_in(option_id, traveler_id));
revoke all on public.lodging_votes from anon, authenticated;
grant select, insert, delete on public.lodging_votes to authenticated;
grant update (vote, updated_at) on public.lodging_votes to authenticated;

alter table public.lodging_comments enable row level security;
create policy "members read comments on places" on public.lodging_comments for select to authenticated
  using (private.is_trip_member(private.trip_of_lodging(option_id)));
create policy "comment as yourself" on public.lodging_comments for insert to authenticated
  with check (private.can_weigh_in(option_id, traveler_id));
create policy "edit your own comment" on public.lodging_comments for update to authenticated
  using (private.can_weigh_in(option_id, traveler_id)) with check (private.can_weigh_in(option_id, traveler_id));
create policy "delete your own comment" on public.lodging_comments for delete to authenticated
  using (private.can_weigh_in(option_id, traveler_id));
revoke all on public.lodging_comments from anon, authenticated;
grant select, insert, delete on public.lodging_comments to authenticated;
grant update (body, updated_at) on public.lodging_comments to authenticated;
