-- TripTab: a plan's payments make its bill, in the database (Mike's 12/23 ask: pressure test payments
-- and balances, then fix everything together). Until now the app saved a payment, then worked out the
-- plan's one bill and saved that too. Found by the test:
--   * two Owners at once, or a connection lost between the two saves, left the bill short or missing;
--   * a cost already logged was replaced by the first payment, or erased by editing an unpaid one;
--   * a split by shares, percent or exact amounts went back to even;
--   * undoing or editing the cost left payments marked paid that no balance counted;
--   * removing a person took their payments with them.
-- Now a trigger keeps the bill equal to the payments marked paid, in the same transaction, and the
-- bill can't be changed apart from them. Nothing stored is rewritten: production's one plan with
-- payments already matches its bill (checked 12/23).
--
-- Whoever made each payment is read from plan_payments by the app (withPayers), so expenses.paid_by on
-- such a bill is only the first of them.

-- Spreads a cost's shares over a new total, keeping how it's split: even stays even, shares and
-- percent keep their weights, exact amounts keep their proportions. Leftover cents go to the largest
-- remainders, so the parts always add up.
create function private.respread_shares(p_expense uuid, p_total int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_mode public.split_mode;
  v_sum numeric;
begin
  select split_mode into v_mode from public.expenses where id = p_expense;
  select sum(case v_mode when 'even' then 1 when 'exact' then amount_cents else coalesce(weight, 0) end)
    into v_sum from public.expense_shares where expense_id = p_expense;
  with parts as (
    select s.traveler_id, t.created_at,
           case when coalesce(v_sum, 0) = 0 then p_total::numeric / count(*) over ()
                else p_total::numeric * (case v_mode when 'even' then 1 when 'exact' then s.amount_cents else coalesce(s.weight, 0) end) / v_sum end as exact
      from public.expense_shares s join public.travelers t on t.id = s.traveler_id
     where s.expense_id = p_expense
  ), ranked as (
    select traveler_id, floor(exact)::int as base,
           row_number() over (order by exact - floor(exact) desc, created_at, traveler_id) as rn,
           p_total - sum(floor(exact)) over () as left_over
      from parts
  )
  update public.expense_shares s
     set amount_cents = r.base + case when r.rn <= r.left_over then 1 else 0 end
    from ranked r
   where s.expense_id = p_expense and s.traveler_id = r.traveler_id;
end $$;
revoke execute on function private.respread_shares(uuid, int) from public, anon, authenticated;

-- Sets one plan's bill to its paid payments. p_had_paid: it had a paid payment before this change, so
-- its bill came from payments; otherwise a bill there is a cost someone logged, and it isn't touched.
create function private.sync_payments_bill(p_item uuid, p_had_paid boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  i public.items;
  b public.expenses;
  v_total bigint;
  v_payer uuid;
  v_bill uuid;
  v_n int;
begin
  -- One change to a plan's money at a time: the second waits here, then counts the first one too.
  select * into i from public.items where id = p_item for update;
  if not found or not exists (select 1 from public.trips where id = i.trip_id) then return; end if;

  select coalesce(sum(amount_cents), 0) into v_total from public.plan_payments where item_id = p_item and paid;
  select paid_by into v_payer from public.plan_payments where item_id = p_item and paid order by position, created_at, id limit 1;
  select * into b from public.expenses where item_id = p_item and not own;

  if v_total = 0 then
    if p_had_paid and b.id is not null then
      delete from public.expenses where id = b.id;
      update public.items set status = 'planned' where id = p_item and status = 'confirmed';
    end if;
    return;
  end if;
  if i.pay_mode = 'own' then
    raise exception 'Everyone pays their own on this plan. Make it one bill, split, before adding payments' using errcode = '23514';
  end if;
  if v_total > 100000000 then
    raise exception 'That comes to more than TripTab can log on one plan' using errcode = '22023';
  end if;
  -- A logged cost becomes what's been paid only once the payments, paid and still to pay, cover it.
  if b.id is not null and not p_had_paid
     and (select sum(amount_cents) from public.plan_payments where item_id = p_item) < b.total_cents then
    raise exception 'This plan already has a cost logged. Reload TripTab, then say if this payment is part of it or on top of it' using errcode = '23514';
  end if;

  if b.id is null then
    insert into public.expenses (trip_id, item_id, description, day, total_cents, paid_by, split_mode, created_by)
    values (i.trip_id, p_item, i.title, i.day, v_total, v_payer, 'even', auth.uid())
    returning id into v_bill;
    insert into public.expense_shares (expense_id, traveler_id, amount_cents)
    select v_bill, t.id, 0
      from public.travelers t left join public.item_people ip on ip.item_id = p_item and ip.traveler_id = t.id
     where t.trip_id = i.trip_id and coalesce(ip.going, i.kind <> 'flight');
    get diagnostics v_n = row_count;
    -- Nobody marked as going: everyone's in, rather than a bill nobody owes.
    if v_n = 0 then
      insert into public.expense_shares (expense_id, traveler_id, amount_cents)
      select v_bill, t.id, 0 from public.travelers t where t.trip_id = i.trip_id;
    end if;
    perform private.respread_shares(v_bill, v_total::int);
  else
    if b.total_cents <> v_total then perform private.respread_shares(b.id, v_total::int); end if;
    -- The payments hold any other currency, and what the card charged is entered on them.
    update public.expenses
       set total_cents = v_total, paid_by = v_payer, currency = null, foreign_cents = null, fx_pending = false
     where id = b.id;
  end if;
  if i.status <> 'confirmed' then update public.items set status = 'confirmed' where id = p_item; end if;
end $$;
revoke execute on function private.sync_payments_bill(uuid, boolean) from public, anon, authenticated;

create function private.plan_payments_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- Back from the trash: the bill comes back with it, as it was.
  if current_setting('triptab.restoring', true) = 'on' then return null; end if;
  if tg_op = 'INSERT' then
    for r in
      select n.item_id, exists (select 1 from public.plan_payments p where p.item_id = n.item_id and p.paid and p.id not in (select id from new_rows)) as had
        from new_rows n group by n.item_id order by n.item_id
    loop perform private.sync_payments_bill(r.item_id, r.had); end loop;
  elsif tg_op = 'UPDATE' then
    for r in
      select x.item_id,
             exists (select 1 from old_rows o where o.item_id = x.item_id and o.paid)
             or exists (select 1 from public.plan_payments p where p.item_id = x.item_id and p.paid and p.id not in (select id from new_rows)) as had
        from (select item_id from old_rows union select item_id from new_rows) x order by x.item_id
    loop perform private.sync_payments_bill(r.item_id, r.had); end loop;
  else
    for r in
      select o.item_id, bool_or(o.paid) as had from old_rows o group by o.item_id order by o.item_id
    loop
      -- Only an unpaid one went: the bill doesn't move.
      if r.had then perform private.sync_payments_bill(r.item_id, true); end if;
    end loop;
  end if;
  return null;
end $$;
revoke execute on function private.plan_payments_changed() from public, anon, authenticated;

create trigger plan_payments_bill_insert after insert on public.plan_payments
  referencing new table as new_rows for each statement execute function private.plan_payments_changed();
create trigger plan_payments_bill_update after update on public.plan_payments
  referencing old table as old_rows new table as new_rows for each statement execute function private.plan_payments_changed();
create trigger plan_payments_bill_delete after delete on public.plan_payments
  referencing old table as old_rows for each statement execute function private.plan_payments_changed();

-- Confirming a plan that has payments changes only how it's split: its total is what's been paid.
create or replace function public.confirm_item(p_item uuid, p_total_cents int, p_paid_by uuid, p_split_mode public.split_mode, p_shares jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  i record;
  v_expense uuid;
  v_payments int;
  v_paid bigint;
  v_payer uuid := p_paid_by;
begin
  select * into i from public.items where id = p_item for update;
  if not found then raise exception 'That plan is gone' using errcode = 'P0002'; end if;
  if not private.is_trip_owner(i.trip_id) then raise exception 'Only owners can do that' using errcode = '42501'; end if;
  select count(*), coalesce(sum(amount_cents) filter (where paid), 0) into v_payments, v_paid
    from public.plan_payments where item_id = p_item;
  if v_payments > 0 then
    if v_paid = 0 or p_total_cents is distinct from v_paid then
      raise exception 'This plan''s cost comes from its payments. Change those instead' using errcode = '23514';
    end if;
    select paid_by into v_payer from public.plan_payments where item_id = p_item and paid order by position, created_at, id limit 1;
  end if;
  if i.pay_mode = 'own' then
    if exists (select 1 from public.expenses where item_id = p_item and own) then
      raise exception 'People have logged their own costs on this plan. Clear those to make it one bill' using errcode = '22023';
    end if;
    -- Confirming with one cost and a payer makes it one bill (nothing was logged, so it may switch).
    update public.items set pay_mode = 'split' where id = p_item;
  end if;
  select id into v_expense from public.expenses where item_id = p_item and not own;
  v_expense := private.write_expense(i.trip_id, v_expense, p_item, i.title, i.day, p_total_cents, v_payer, p_split_mode, p_shares);
  update public.items set status = 'confirmed' where id = p_item;
  return v_expense;
end $$;

create or replace function public.unconfirm_item(p_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_trip uuid;
  v_mode public.pay_mode;
begin
  select trip_id, pay_mode into v_trip, v_mode from public.items where id = p_item for update;
  if v_trip is null or not private.is_trip_owner(v_trip) then
    raise exception 'Only owners can do that' using errcode = '42501';
  end if;
  if v_mode = 'own' then
    raise exception 'On this plan each person clears their own line' using errcode = '22023';
  end if;
  if exists (select 1 from public.plan_payments where item_id = p_item and paid) then
    raise exception 'This plan''s cost comes from its payments. Change those instead' using errcode = '23514';
  end if;
  delete from public.expenses where item_id = p_item and not own;
  update public.items set status = 'planned' where id = p_item;
end $$;

-- A bill logged in dollars after one in euros kept the euros, still waiting for a card charge that
-- would then have changed it. Any change to a cost's total clears the other currency; the app sets it
-- again (set_expense_fx) when the new total has one.
create function private.clear_stale_fx() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.total_cents is distinct from old.total_cents and not new.own
     and new.currency is not distinct from old.currency and new.foreign_cents is not distinct from old.foreign_cents
     and current_setting('triptab.settling_fx', true) is distinct from 'on' then
    new.currency := null; new.foreign_cents := null; new.fx_pending := false;
  end if;
  return new;
end $$;
revoke execute on function private.clear_stale_fx() from public, anon, authenticated;
create trigger expenses_clear_stale_fx before update of total_cents on public.expenses
  for each row execute function private.clear_stale_fx();

-- As before (C33), and it now says it's the card charge moving the total, so the euros stay.
create or replace function public.settle_fx(p_expense uuid, p_total_cents int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.expenses;
begin
  select * into v from public.expenses where id = p_expense for update;
  if v.id is null or not (private.is_trip_owner(v.trip_id) or private.is_my_traveler(v.paid_by)) then
    raise exception 'Only whoever paid, or an owner, can do that' using errcode = '42501';
  end if;
  if not v.fx_pending then return; end if;
  if p_total_cents is not null then
    if p_total_cents < 0 or p_total_cents > 100000000 then raise exception 'Enter what the card charged' using errcode = '22023'; end if;
    with parts as (
      select traveler_id,
             case when v.total_cents = 0 then p_total_cents::numeric / count(*) over ()
                  else amount_cents::numeric * p_total_cents / v.total_cents end as exact
        from public.expense_shares where expense_id = p_expense
    ), ranked as (
      select traveler_id, floor(exact)::int as base,
             row_number() over (order by exact - floor(exact) desc, traveler_id) as rn,
             p_total_cents - sum(floor(exact)) over () as left_over
        from parts
    )
    update public.expense_shares s
       set amount_cents = r.base + case when r.rn <= r.left_over then 1 else 0 end
      from ranked r
     where s.expense_id = p_expense and s.traveler_id = r.traveler_id;
    perform set_config('triptab.settling_fx', 'on', true);
    update public.expenses set total_cents = p_total_cents where id = p_expense;
    perform set_config('triptab.settling_fx', 'off', true);
  end if;
  update public.expenses set fx_pending = false where id = p_expense;
end $$;

-- Payments belong to one bill: a plan with any can't switch to everyone paying their own.
create or replace function public.guard_pay_mode() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.pay_mode is distinct from old.pay_mode then
    if exists (select 1 from public.expenses where item_id = new.id) then
      raise exception 'Clear what''s logged on this plan before switching who pays' using errcode = '23514';
    end if;
    if new.pay_mode = 'own' and exists (select 1 from public.plan_payments where item_id = new.id) then
      raise exception 'Remove this plan''s payments before switching who pays' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- Someone who made (or is down to make) a payment can't be taken off the trip until it's changed, the
-- same as someone on a cost. It used to take their payments with them.
alter table public.plan_payments drop constraint plan_payments_paid_by_fkey;
alter table public.plan_payments add constraint plan_payments_paid_by_fkey foreign key (paid_by) references public.travelers (id);

create or replace function public.delete_trip_expenses() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.payments where trip_id = old.id;
  delete from public.expenses where trip_id = old.id;
  delete from public.plan_payments where trip_id = old.id;
  return old;
end $$;

-- 200 recorded payments a day per account, like the other write caps (20261130170000): one viewer
-- could add thousands.
create function private.cap_payments() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or current_setting('triptab.restoring', true) = 'on' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('triptab-write-cap:' || v_uid::text, 0));
  if (select count(*) from public.payments where created_by = v_uid and created_at > now() - interval '24 hours') >= 200 then
    raise exception 'TripTab allows 200 new payments a day per account. Try again tomorrow.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function private.cap_payments() from public, anon, authenticated;
create trigger payments_cap before insert on public.payments for each row execute function private.cap_payments();
