-- Logistics, second pass (Mike's ask, 12/12). Additive only: one column and one small table.
--
-- date_polls.decided_at: an Owner locked in the trip's dates from the group's answers. The poll and
-- everyone's days are kept (so the decision can be reopened), but the Logistics tab now shows the
-- decision instead of asking for more days.
-- lodging_done: "I'm done voting" on the places to stay (from a friend's ski-trip app): one row a
-- person, so the organizer sees who has weighed in on every place and who hasn't.

alter table public.date_polls add column decided_at timestamptz;
grant update (decided_at) on public.date_polls to authenticated;

create table public.lodging_done (
  traveler_id uuid primary key references public.travelers (id) on delete cascade,
  trip_id uuid not null references public.trips (id) on delete cascade,
  done_at timestamptz not null default now()
);
create index lodging_done_trip on public.lodging_done (trip_id);

alter table public.lodging_done enable row level security;
create policy "members see who is done voting" on public.lodging_done for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "say you're done voting" on public.lodging_done for insert to authenticated
  with check (private.is_my_spot(trip_id, traveler_id));
create policy "take back done voting" on public.lodging_done for delete to authenticated
  using (private.is_my_spot(trip_id, traveler_id));
revoke all on public.lodging_done from anon, authenticated;
grant select, insert, delete on public.lodging_done to authenticated;
