-- Find a place (Mike's 12/6 ask): adding a plan, an Owner searches Google for a place by part of its
-- name and picks one from a list. Each search is logged in places_calls as feature 'search', so the
-- find-place Edge Function can hold its own daily caps (150 a day for the app, 30 a person: Text
-- Search Pro's 5,000 free a month) apart from T13's 32 star lookups a day.
--
-- Additive: widens one check to allow the new feature and adds an index for the per-person count.
-- No row is changed.

alter table public.places_calls drop constraint if exists places_calls_feature_check;
alter table public.places_calls add constraint places_calls_feature_check check (feature in ('plan', 'ask', 'search'));
create index if not exists places_calls_by_user_day on public.places_calls (user_id, created_at);
