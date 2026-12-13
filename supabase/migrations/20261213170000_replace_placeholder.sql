-- TripTab: swap a placeholder for a real person (Mike's ask, 12/13). An Owner can add someone
-- who hasn't joined (say "8th man") and put them on costs so the split comes out right. When the
-- real friend joins as their own person, the Owner taps "This is..." on the placeholder's row and
-- everything the placeholder had moves to that person: cost shares (added to any share they
-- already had), bills paid, payments, plans, votes, availability, lodging votes and comments,
-- packing, action items. Then the placeholder is removed. One transaction: all of it or none.
--
-- Rules: Owners only; the placeholder must not have joined; both people on the same trip.

create function public.replace_placeholder(p_placeholder uuid, p_with uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ph public.travelers;
  tgt public.travelers;
  clash text;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into ph from public.travelers where id = p_placeholder;
  select * into tgt from public.travelers where id = p_with;
  if ph.id is null or tgt.id is null or ph.trip_id <> tgt.trip_id then
    raise exception 'Both people need to be on this trip' using errcode = '22023';
  end if;
  if not private.is_trip_owner(ph.trip_id) then
    raise exception 'Only the trip''s owners can do that' using errcode = '42501';
  end if;
  if ph.id = tgt.id then raise exception 'Pick someone else' using errcode = '22023'; end if;
  if ph.user_id is not null then
    raise exception '% has joined, so they aren''t a placeholder', ph.name using errcode = '22023';
  end if;

  -- Their own costs on the same plan can't both stay (one own line per person per plan).
  select e.description into clash
    from public.expenses e
   where e.own and e.paid_by = ph.id
     and exists (select 1 from public.expenses o where o.own and o.paid_by = tgt.id and o.item_id = e.item_id)
   limit 1;
  if clash is not null then
    raise exception 'Both have their own cost on "%". Remove one first.', clash using errcode = '23505';
  end if;

  -- Cost shares: add the placeholder's share to theirs where both are on a cost, else move it.
  -- An even split with one person now holding two shares stays right as exact amounts.
  update public.expenses e set split_mode = 'exact'
   where e.split_mode = 'even'
     and exists (select 1 from public.expense_shares p where p.expense_id = e.id and p.traveler_id = ph.id)
     and exists (select 1 from public.expense_shares s where s.expense_id = e.id and s.traveler_id = tgt.id);
  update public.expense_shares s
     set amount_cents = s.amount_cents + p.amount_cents,
         weight = case when s.weight is null or p.weight is null then coalesce(s.weight, p.weight) else s.weight + p.weight end
    from public.expense_shares p
   where p.traveler_id = ph.id and s.traveler_id = tgt.id and s.expense_id = p.expense_id;
  delete from public.expense_shares p
   where p.traveler_id = ph.id
     and exists (select 1 from public.expense_shares s where s.expense_id = p.expense_id and s.traveler_id = tgt.id);
  update public.expense_shares set traveler_id = tgt.id where traveler_id = ph.id;

  update public.expenses set paid_by = tgt.id where paid_by = ph.id;
  update public.plan_payments set paid_by = tgt.id where paid_by = ph.id;

  -- Payments between the two would become someone paying themselves: they no longer mean anything.
  delete from public.payments
   where (from_traveler = ph.id and to_traveler = tgt.id) or (from_traveler = tgt.id and to_traveler = ph.id);
  update public.payments set from_traveler = tgt.id where from_traveler = ph.id;
  update public.payments set to_traveler = tgt.id where to_traveler = ph.id;

  -- Plans: going if either was going.
  update public.item_people s set going = s.going or p.going
    from public.item_people p
   where p.traveler_id = ph.id and s.traveler_id = tgt.id and s.item_id = p.item_id;
  delete from public.item_people p
   where p.traveler_id = ph.id
     and exists (select 1 from public.item_people s where s.item_id = p.item_id and s.traveler_id = tgt.id);
  update public.item_people set traveler_id = tgt.id where traveler_id = ph.id;

  -- One-per-person rows: the real person's own answer wins; else the placeholder's moves over.
  update public.item_votes p set traveler_id = tgt.id
   where p.traveler_id = ph.id
     and not exists (select 1 from public.item_votes s where s.item_id = p.item_id and s.traveler_id = tgt.id);
  update public.packing_marks p set traveler_id = tgt.id
   where p.traveler_id = ph.id
     and not exists (select 1 from public.packing_marks s where s.item_id = p.item_id and s.traveler_id = tgt.id);
  update public.lodging_votes p set traveler_id = tgt.id
   where p.traveler_id = ph.id
     and not exists (select 1 from public.lodging_votes s where s.option_id = p.option_id and s.traveler_id = tgt.id);
  update public.lodging_comments p set traveler_id = tgt.id
   where p.traveler_id = ph.id
     and not exists (select 1 from public.lodging_comments s where s.option_id = p.option_id and s.traveler_id = tgt.id);
  update public.availability set traveler_id = tgt.id
   where traveler_id = ph.id and not exists (select 1 from public.availability where traveler_id = tgt.id);
  update public.lodging_done set traveler_id = tgt.id
   where traveler_id = ph.id and not exists (select 1 from public.lodging_done where traveler_id = tgt.id);

  update public.packing_items set traveler_id = tgt.id where traveler_id = ph.id;
  update public.packing_items set suggested_by = tgt.id where suggested_by = ph.id;
  update public.action_items set assignee = tgt.id where assignee = ph.id;
  update public.lodging_options set added_by = tgt.id where added_by = ph.id;
  update public.inbox_items set from_traveler = tgt.id where from_traveler = ph.id;
  update public.invite_emails set traveler_id = tgt.id where traveler_id = ph.id;

  -- Anything left (a duplicate vote, mark or availability) goes with the placeholder.
  delete from public.travelers where id = ph.id;
end $$;

revoke execute on function public.replace_placeholder(uuid, uuid) from public, anon;
grant execute on function public.replace_placeholder(uuid, uuid) to authenticated;
