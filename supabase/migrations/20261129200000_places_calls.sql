-- T13 (Mike's C65, 11/24; the key and the 32-a-day cap set 11/29): Google star ratings on AI idea
-- cards. Each Places API lookup is logged here, so the Edge Functions can hold the app-wide daily
-- cap (32 a day keeps inside the 1,000 free a month) and the build log can show what it cost.
-- Only the count and the list price are kept: no rating, no place name, no request text.
--
-- Additive: one new table, nothing existing is rewritten. The Edge Functions write it with the
-- service role; nobody else can read or write it.

create table if not exists public.places_calls (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  trip_id uuid references public.trips (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  feature text not null check (feature in ('plan', 'ask')),
  result text not null check (result in ('found', 'no_match', 'error', 'quota')),
  -- List price of the request (Text Search Enterprise, $35 per 1,000 after the first 1,000 a month).
  list_cost_usd numeric(8, 4) not null default 0.035,
  test_run boolean not null default false
);
create index if not exists places_calls_by_day on public.places_calls (created_at);

alter table public.places_calls enable row level security;
revoke all on public.places_calls from anon, authenticated;
