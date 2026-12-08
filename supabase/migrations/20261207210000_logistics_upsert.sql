-- Logistics (12/7), a follow-up to 20261207200000_logistics.sql: the app saves your answer, vote and
-- comment with an upsert (insert, or update if you already have one), and an upsert's update writes
-- every column it was given, keys included. So the key columns need the update grant too. Row-level
-- security is unchanged: an update still has to leave the row as your own spot on that trip or place.
grant update (trip_id, traveler_id) on public.availability to authenticated;
grant update (option_id, traveler_id) on public.lodging_votes to authenticated;
grant update (option_id, traveler_id) on public.lodging_comments to authenticated;
grant update (trip_id) on public.date_polls to authenticated;
