-- TripTab: edit a recorded payment (Mike's 12/11 review). Until now a payment could only be
-- removed and recorded again; tapping one did nothing. Who can edit is who can remove: whoever
-- recorded it, or an Owner. What it becomes must still pass the recording rule: both people on
-- the trip, and an Owner or one of the two people. created_by and the trip never change.

create policy "edit a payment you recorded, or any as an owner" on public.payments for update to authenticated
  using (private.is_trip_owner(trip_id) or created_by = (select auth.uid()))
  with check (
    private.is_trip_member(trip_id)
    and private.on_trip(trip_id, from_traveler) and private.on_trip(trip_id, to_traveler)
    and (private.is_trip_owner(trip_id) or private.is_my_traveler(from_traveler) or private.is_my_traveler(to_traveler))
  );

grant update (from_traveler, to_traveler, amount_cents, paid_on, method, note) on public.payments to authenticated;
