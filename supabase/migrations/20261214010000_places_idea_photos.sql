-- Explore photos past the rich pool (Mike's call, 12/13): once the day's 16 rich lookups (stars and
-- photos) are used, an Explore card asks Google for the place with its photo but no stars, a Text
-- Search Pro request from the free search pool. Those rows are logged as feature 'idea' so they can
-- be held to 60 a day apart from place search, while still counting toward the app's 150 a day.
--
-- Additive: widens one check. No row is changed.

alter table public.places_calls drop constraint if exists places_calls_feature_check;
alter table public.places_calls add constraint places_calls_feature_check check (feature in ('plan', 'ask', 'search', 'idea'));
