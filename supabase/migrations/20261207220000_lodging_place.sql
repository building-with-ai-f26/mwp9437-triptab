-- Where a lodging option is (Mike's map ask, 12/7): an area or address someone types, so the trip
-- map can pin it. Free text only; the browser looks it up on a free map service, nothing is stored
-- beyond the words. Same who-can-change rules as the rest of the option.
alter table public.lodging_options
  add column if not exists place text check (place is null or char_length(place) between 1 and 200);

grant update (place) on public.lodging_options to authenticated;
