-- Explore (Mike's ask, 12/12): a tab of ideas for the trip, ready before anyone searches. The
-- explore-ideas Edge Function finds real places for each stop (web search, like Ask AI), grouped in
-- six kinds that don't overlap: places to stay, restaurants, bars and nightlife, sightseeing,
-- activities, and events and shows. They're picked for the group's preferences, the place, the
-- dates and what's already on the itinerary, and saved here so everyone on the trip sees the same
-- ideas without paying for them twice.
--
-- Written only by the function (service role). Everyone on the trip reads them; an Owner can take one
-- off ("Not for us"). Adding an idea makes an ordinary Suggested plan (items) or a place to stay to
-- vote on (lodging_options); the idea itself isn't changed.

create table public.trip_ideas (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  stop text not null check (char_length(stop) between 1 and 120),
  category text not null check (category in ('stay', 'eat', 'drink', 'see', 'do', 'events')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 200),
  why text not null default '' check (char_length(why) <= 240),
  price_level text check (price_level is null or price_level in ('$', '$$', '$$$', '$$$$')),
  best_part text not null check (best_part in ('morning', 'day', 'evening', 'night')),
  best_day date,
  best_time text check (best_time is null or char_length(best_time) <= 12),
  needs_reservation boolean not null default false,
  location text check (location is null or char_length(location) <= 200),
  source_url text not null check (char_length(source_url) <= 500 and source_url ~* '^https?://'),
  position int not null default 0,
  made_by uuid references auth.users (id) on delete set null,
  made_at timestamptz not null default now()
);
create index trip_ideas_trip on public.trip_ideas (trip_id, stop, category, position);

-- Ideas to pick from, not a listings site: 120 a trip (counted in the database, rule 11).
create function private.cap_trip_ideas() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('triptab-ideas:' || new.trip_id::text, 0));
  if (select count(*) from public.trip_ideas where trip_id = new.trip_id) >= 120 then
    raise exception 'A trip holds 120 ideas at most. Take some off first.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function private.cap_trip_ideas() from public, anon, authenticated;
create trigger trip_ideas_cap before insert on public.trip_ideas
  for each row execute function private.cap_trip_ideas();

alter table public.trip_ideas enable row level security;
create policy "members read the ideas" on public.trip_ideas for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "owners take ideas off" on public.trip_ideas for delete to authenticated
  using (private.is_trip_owner(trip_id));
revoke all on public.trip_ideas from anon, authenticated;
grant select, delete on public.trip_ideas to authenticated;
