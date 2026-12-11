-- TripTab: a trash bin (Mike's 12/11 ask: "what happens if we accidentally delete the trip? ...
-- We should probably have like a trash bin"). Deleting a trip, a plan, a recorded payment or a
-- general cost from the app now goes through trash_delete: it saves the row and everything that
-- goes with it (a plan's bill, shares, who's in, votes, payment schedule; a trip's people, plans,
-- money, packing, logistics and the rest) as JSON in public.trash, then deletes for real. So the
-- app, the balances and every policy keep working on the live tables exactly as before, and
-- restore_trash puts the saved rows back, ids and all, so links and balances come back as they
-- were. Anything in the trash goes for good after 30 days, or at once with Delete for good.
--
-- Who can delete is unchanged (same rules as the delete policies): an Owner deletes a trip, a plan
-- or a general cost; whoever recorded a payment, or an Owner, removes it. Who can restore: for a
-- trip, whoever was an Owner when it was deleted; for the rest, the trip's Owners or whoever
-- deleted it. A plain DELETE through the API still deletes without the trash (the tests' clean-up,
-- splitting a plan into days).

create table public.trash (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('trip', 'plan', 'payment', 'expense')),
  trip_id uuid not null, -- no foreign key: the trip itself may be in the trash
  row_id uuid not null,
  label text not null,
  detail text,
  deleted_by uuid,
  deleted_by_name text,
  deleted_at timestamptz not null default now(),
  owners uuid[] not null default '{}',
  rows jsonb not null,           -- [{t: 'public.items', rows: [...]}, ...], parents first
  relinks jsonb not null default '[]' -- rows elsewhere whose link was set to null: [{t, col, pairs: [{id, v}]}]
);
create index trash_trip_idx on public.trash (trip_id, deleted_at desc);
create index trash_owners_idx on public.trash using gin (owners);
create index trash_deleted_at_idx on public.trash (deleted_at);
alter table public.trash enable row level security;
-- No policies: read and written only through the functions below.
revoke all on public.trash from anon, authenticated;

-- Collects every row that deleting p_ids from p_table takes with it (foreign keys ON DELETE
-- CASCADE, followed down), and the rows whose link would be set to null (ON DELETE SET NULL).
-- Follows the database's own foreign keys, so a table added later is saved too.
create or replace function private.trash_collect(p_table regclass, p_ids text[], p_depth int, inout p_rows jsonb, inout p_relinks jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  fk record;
  v_rows jsonb;
  v_ids text[];
  v_has_id boolean;
begin
  if p_depth > 8 or coalesce(cardinality(p_ids), 0) = 0 then return; end if;
  for fk in
    select c.conrelid::regclass as child, a.attname as col, c.confdeltype as act,
           pg_catalog.format_type(a.atttypid, a.atttypmod) as typ
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = p_table and cardinality(c.conkey) = 1
       and c.confdeltype in ('c', 'n')
     order by c.conrelid::regclass::text, a.attname
  loop
    v_has_id := exists (
      select 1 from pg_catalog.pg_attribute
       where attrelid = fk.child and attname = 'id' and attnum > 0 and not attisdropped
    );
    if fk.act = 'c' then
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from %s x where x.%I = any($1::%s[])', fk.child, fk.col, fk.typ)
        into v_rows using p_ids;
      if jsonb_array_length(v_rows) > 0 then
        p_rows := p_rows || jsonb_build_array(jsonb_build_object('t', fk.child::text, 'rows', v_rows));
        if v_has_id then
          select array_agg(r->>'id') into v_ids from jsonb_array_elements(v_rows) r;
          select c.p_rows, c.p_relinks into p_rows, p_relinks
            from private.trash_collect(fk.child, v_ids, p_depth + 1, p_rows, p_relinks) c;
        end if;
      end if;
    elsif v_has_id then
      execute format('select jsonb_agg(jsonb_build_object(''id'', x.id, ''v'', x.%I)) from %s x where x.%I = any($1::%s[])', fk.col, fk.child, fk.col, fk.typ)
        into v_rows using p_ids;
      if v_rows is not null then
        p_relinks := p_relinks || jsonb_build_array(jsonb_build_object('t', fk.child::text, 'col', fk.col, 'pairs', v_rows));
      end if;
    end if;
  end loop;
end $$;
revoke all on function private.trash_collect(regclass, text[], int, jsonb, jsonb) from public, anon, authenticated;

-- Moves one trip, plan, payment or general cost to the trash and deletes it. Returns the trash id
-- (for Undo).
create or replace function public.trash_delete(p_kind text, p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_table regclass;
  v_trip uuid;
  v_label text;
  v_detail text;
  v_ok boolean := false;
  v_root jsonb;
  v_rows jsonb;
  v_relinks jsonb := '[]'::jsonb;
  v_owners uuid[];
  v_name text;
  v_trash uuid;
  r record;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  if p_kind = 'trip' then
    v_table := 'public.trips';
    select t.id, t.name, t.start_date, t.end_date into r from public.trips t where t.id = p_id;
    if found then
      v_trip := r.id;
      v_label := r.name;
      v_detail := to_char(r.start_date, 'Mon FMDD') || ' to ' || to_char(r.end_date, 'Mon FMDD, YYYY');
      v_ok := private.is_trip_owner(r.id);
    end if;
  elsif p_kind = 'plan' then
    v_table := 'public.items';
    select i.trip_id, i.title, i.day into r from public.items i where i.id = p_id;
    if found then
      v_trip := r.trip_id;
      v_label := r.title;
      v_detail := to_char(r.day, 'Dy Mon FMDD');
      v_ok := private.is_trip_owner(r.trip_id);
    end if;
  elsif p_kind = 'payment' then
    v_table := 'public.payments';
    select p.trip_id, p.created_by, p.amount_cents, f.name as from_name, t.name as to_name into r
      from public.payments p
      left join public.travelers f on f.id = p.from_traveler
      left join public.travelers t on t.id = p.to_traveler
     where p.id = p_id;
    if found then
      v_trip := r.trip_id;
      v_label := coalesce(r.from_name, 'Someone') || ' paid ' || coalesce(r.to_name, 'someone');
      v_detail := '$' || to_char(r.amount_cents / 100.0, 'FM999,999,990.00');
      v_ok := private.is_trip_owner(r.trip_id) or r.created_by = v_uid;
    end if;
  elsif p_kind = 'expense' then
    v_table := 'public.expenses';
    select e.trip_id, e.description, e.total_cents as amount_cents into r from public.expenses e where e.id = p_id and e.item_id is null;
    if found then
      v_trip := r.trip_id;
      v_label := r.description;
      v_detail := '$' || to_char(r.amount_cents / 100.0, 'FM999,999,990.00');
      v_ok := private.is_trip_owner(r.trip_id);
    end if;
  else
    raise exception 'Can''t delete that.' using errcode = '22023';
  end if;

  if v_trip is null then
    raise exception 'It''s already gone.' using errcode = 'P0002';
  end if;
  if not v_ok then
    raise exception 'Only the trip''s owners can do that.' using errcode = '42501';
  end if;

  execute format('select to_jsonb(x) from %s x where x.id = $1', v_table) into v_root using p_id;
  v_rows := jsonb_build_array(jsonb_build_object('t', v_table::text, 'rows', jsonb_build_array(v_root)));
  select c.p_rows, c.p_relinks into v_rows, v_relinks
    from private.trash_collect(v_table, array[p_id::text], 1, v_rows, v_relinks) c;

  select coalesce(array_agg(distinct t.user_id), '{}') into v_owners
    from public.travelers t where t.trip_id = v_trip and t.role = 'owner' and t.user_id is not null;
  select t.name into v_name from public.travelers t where t.trip_id = v_trip and t.user_id = v_uid limit 1;

  insert into public.trash (kind, trip_id, row_id, label, detail, deleted_by, deleted_by_name, owners, rows, relinks)
  values (p_kind, v_trip, p_id, coalesce(nullif(v_label, ''), 'Untitled'), v_detail, v_uid, v_name, v_owners, v_rows, v_relinks)
  returning id into v_trash;

  execute format('delete from %s where id = $1', v_table) using p_id;

  delete from public.trash where deleted_at < now() - interval '30 days';
  return v_trash;
end $$;
revoke all on function public.trash_delete(text, uuid) from public, anon;
grant execute on function public.trash_delete(text, uuid) to authenticated;

-- Whether the signed-in person may see, restore or empty one trash entry.
create or replace function private.can_use_trash(p_kind text, p_trip uuid, p_owners uuid[], p_deleted_by uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then false
    when p_kind = 'trip' then (select auth.uid()) = any(p_owners) or (select auth.uid()) = p_deleted_by
    else exists (select 1 from public.trips where id = p_trip)
         and (private.is_trip_owner(p_trip) or (select auth.uid()) = p_deleted_by)
  end
$$;
revoke all on function private.can_use_trash(text, uuid, uuid[], uuid) from public, anon;
grant execute on function private.can_use_trash(text, uuid, uuid[], uuid) to authenticated;

-- What's in the trash: your deleted trips (p_trip null), or one trip's deleted plans, payments and
-- costs. Newest first; nothing older than 30 days.
create or replace function public.trash_list(p_trip uuid default null)
returns table (id uuid, kind text, trip_id uuid, label text, detail text, deleted_at timestamptz, deleted_by_name text, purge_on date)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.trash t where t.deleted_at < now() - interval '30 days';
  return query
    select t.id, t.kind, t.trip_id, t.label, t.detail, t.deleted_at, t.deleted_by_name, (t.deleted_at + interval '30 days')::date
      from public.trash t
     where (case when p_trip is null
                 then t.kind = 'trip' and not exists (select 1 from public.trips x where x.id = t.trip_id)
                 else t.kind <> 'trip' and t.trip_id = p_trip end)
       and private.can_use_trash(t.kind, t.trip_id, t.owners, t.deleted_by)
     order by t.deleted_at desc
     limit 200;
end $$;
revoke all on function public.trash_list(uuid) from public, anon;
grant execute on function public.trash_list(uuid) to authenticated;

-- Puts a trash entry back, every saved row with its own id, then re-links rows elsewhere that
-- pointed at it. Returns {kind, trip_id, row_id}.
create or replace function public.restore_trash(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.trash%rowtype;
  v_left jsonb;
  v_next jsonb;
  g jsonb;
  l jsonb;
  v_progress boolean;
  v_cols text;
  v_typ text;
  v_item text;
  v_err text;
begin
  select * into t from public.trash where trash.id = p_id for update;
  if not found or t.deleted_at < now() - interval '30 days' then
    raise exception 'That''s no longer in the trash.' using errcode = 'P0002';
  end if;
  if t.kind <> 'trip' and not exists (select 1 from public.trips where trips.id = t.trip_id) then
    raise exception 'Its trip is in the trash. Restore the trip first.' using errcode = 'P0002';
  end if;
  if not private.can_use_trash(t.kind, t.trip_id, t.owners, t.deleted_by) then
    raise exception 'Only the trip''s owners can do that.' using errcode = '42501';
  end if;

  -- Restoring isn't a new write: the per-account caps and created_by stamps stand aside.
  perform set_config('triptab.restoring', 'on', true);

  -- Parents before children: a group whose parent isn't back yet waits for the next pass.
  v_left := t.rows;
  while jsonb_array_length(v_left) > 0 loop
    v_next := '[]'::jsonb;
    v_progress := false;
    for g in select * from jsonb_array_elements(v_left) loop
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
        from pg_catalog.pg_attribute a
       where a.attrelid = (g->>'t')::regclass and a.attnum > 0 and not a.attisdropped
         and (g->'rows'->0) ? a.attname;
      begin
        execute format('insert into %s (%s) select %s from jsonb_populate_recordset(null::%s, $1) on conflict do nothing',
                       g->>'t', v_cols, v_cols, g->>'t')
          using g->'rows';
        v_progress := true;
      exception when foreign_key_violation or check_violation then
        -- Its parent may come back later in this pass (a to-do waits for the person it's for).
        v_next := v_next || jsonb_build_array(g);
        v_err := case when sqlstate = '23503'
          then 'It can''t come back as it was: someone or something it belongs to is gone from the trip.'
          else sqlerrm end;
      end;
    end loop;
    if not v_progress then
      raise exception '%', v_err using errcode = '23514';
    end if;
    v_left := v_next;
  end loop;

  for l in select * from jsonb_array_elements(t.relinks) loop
    select pg_catalog.format_type(a.atttypid, a.atttypmod) into v_typ
      from pg_catalog.pg_attribute a where a.attrelid = (l->>'t')::regclass and a.attname = l->>'col';
    if v_typ is not null then
      execute format('update %s x set %I = (e->>''v'')::%s from jsonb_array_elements($1) e where x.id::text = e->>''id'' and x.%I is null',
                     l->>'t', l->>'col', v_typ, l->>'col')
        using l->'pairs';
    end if;
  end loop;

  -- Plans where everyone pays their own take their status from the lines just restored.
  for g in select * from jsonb_array_elements(t.rows) where value->>'t' = 'public.items' loop
    for v_item in select r->>'id' from jsonb_array_elements(g->'rows') r loop
      perform private.sync_own_status(v_item::uuid);
    end loop;
  end loop;

  perform set_config('triptab.restoring', 'off', true);
  delete from public.trash where trash.id = t.id;
  return jsonb_build_object('kind', t.kind, 'trip_id', t.trip_id, 'row_id', t.row_id);
end $$;
revoke all on function public.restore_trash(uuid) from public, anon;
grant execute on function public.restore_trash(uuid) to authenticated;

-- Delete for good, now, rather than in 30 days.
create or replace function public.purge_trash(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.trash%rowtype;
begin
  select * into t from public.trash where trash.id = p_id;
  if not found then return; end if;
  if not private.can_use_trash(t.kind, t.trip_id, t.owners, t.deleted_by) then
    raise exception 'Only the trip''s owners can do that.' using errcode = '42501';
  end if;
  delete from public.trash where trash.id = p_id;
end $$;
revoke all on function public.purge_trash(uuid) from public, anon;
grant execute on function public.purge_trash(uuid) to authenticated;

-- Restoring isn't a new write (see restore_trash): the caps and the created_by stamp stand aside.
create or replace function private.cap_account_writes()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_day int;
  v_kept int;
  v_day_cap int;
  v_kept_cap int;
  v_what text;
begin
  if v_uid is null then return new; end if;
  if current_setting('triptab.restoring', true) = 'on' then return new; end if;
  -- One account's inserts take turns, so a burst can't overshoot (SECURITY.md section 8 item 1).
  perform pg_advisory_xact_lock(hashtextextended('triptab-write-cap:' || v_uid::text, 0));

  if tg_table_name = 'trips' then
    v_what := 'trips'; v_day_cap := 20; v_kept_cap := 100;
    select count(*) filter (where created_at > now() - interval '24 hours'), count(*)
      into v_day, v_kept from public.trips where created_by = v_uid;
  elsif tg_table_name = 'items' then
    v_what := 'plans'; v_day_cap := 500; v_kept_cap := 2000;
    select count(*) filter (where created_at > now() - interval '24 hours'), count(*)
      into v_day, v_kept from public.items where created_by = v_uid;
  else
    v_what := 'to-dos'; v_day_cap := 300; v_kept_cap := 1000;
    select count(*) filter (where created_at > now() - interval '24 hours'), count(*)
      into v_day, v_kept from public.action_items where created_by = v_uid;
  end if;

  if v_day >= v_day_cap then
    raise exception 'TripTab allows % new % a day per account. Try again tomorrow.', v_day_cap, v_what
      using errcode = 'P0001';
  end if;
  if v_kept >= v_kept_cap then
    raise exception 'TripTab allows % % per account. Delete some to add more.', to_char(v_kept_cap, 'FM9,999'), v_what
      using errcode = 'P0001';
  end if;
  return new;
end $function$;

create or replace function private.stamp_created_by()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if current_setting('triptab.restoring', true) = 'on' then return new; end if;
  if (select auth.uid()) is not null then new.created_by := (select auth.uid()); end if;
  return new;
end $function$;

create or replace function private.cap_packing_items()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if current_setting('triptab.restoring', true) = 'on' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('triptab-packing:' || new.trip_id::text, 0));
  if (select count(*) from public.packing_items where trip_id = new.trip_id) >= 600 then
    raise exception 'This trip''s packing lists hold 600 things at most. Remove some first.' using errcode = 'check_violation';
  end if;
  return new;
end $function$;

create or replace function private.cap_lodging_options()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if current_setting('triptab.restoring', true) = 'on' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('triptab-lodging:' || new.trip_id::text, 0));
  if (select count(*) from public.lodging_options where trip_id = new.trip_id) >= 40 then
    raise exception 'A trip holds 40 places to stay at most. Remove some first.' using errcode = 'check_violation';
  end if;
  return new;
end $function$;
