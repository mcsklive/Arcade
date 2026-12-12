-- Café owner role (2026-12-11, owner request): a third role, `cafe_owner`, that can manage the
-- drink menu (add / edit / enable / disable items) and confirm or reject player orders. Admins keep
-- the same powers. Everything is server-checked; the browser only ever paints what the server sent.
--
-- Order flow chosen by the owner: coins are debited when the player taps สั่ง, the order sits as
-- `pending` until the café owner confirms it, and rejecting refunds the coins automatically.

-- 1. role: player | cafe_owner | admin ---------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('player', 'cafe_owner', 'admin'));

-- 2. who may manage the café -------------------------------------------------------------------
create or replace function public.arcade_is_cafe_manager(p_user_id uuid default auth.uid())
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
     where user_id = p_user_id
       and account_status = 'active'
       and role in ('admin', 'cafe_owner')
  );
$$;
revoke all on function public.arcade_is_cafe_manager(uuid) from public, anon;
grant execute on function public.arcade_is_cafe_manager(uuid) to authenticated, service_role;

-- 3. menu items: managers may write; the public still only sees enabled items -------------------
drop policy if exists arcade_menu_items_authed_read on public.arcade_menu_items;
create policy arcade_menu_items_read on public.arcade_menu_items for select to authenticated using (true);
create policy arcade_menu_items_public_read on public.arcade_menu_items for select to anon using (is_enabled);
drop policy if exists arcade_menu_items_manager_write on public.arcade_menu_items;
create policy arcade_menu_items_manager_write on public.arcade_menu_items for all to authenticated
  using (public.arcade_is_cafe_manager()) with check (public.arcade_is_cafe_manager());

drop trigger if exists arcade_menu_items_touch on public.arcade_menu_items;
create trigger arcade_menu_items_touch before update on public.arcade_menu_items
  for each row execute function public.arcade_touch_updated_at();

-- 4. orders: managers read every café order ----------------------------------------------------
drop policy if exists redemptions_read_own on public.reward_redemptions;
create policy redemptions_read_own on public.reward_redemptions for select to authenticated
  using (player_id = auth.uid() or public.arcade_is_admin() or (kind = 'cafe' and public.arcade_is_cafe_manager()));

-- 5. order placement ---------------------------------------------------------------------------
-- Same money rules as before (price, balance check, tip, streak bonus, stamp card, all inside one
-- transaction) with two changes: the row is created as `pending`, and nothing is refunded yet.
create or replace function public.arcade_order_drink(p_player_id uuid, p_menu_item_id uuid, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare
  v_existing public.reward_redemptions%rowtype;
  v_item public.arcade_menu_items%rowtype;
  v_balance bigint; v_order_id uuid; v_reference text;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_last date; v_first_today boolean; v_streak integer := 0;
  v_streak_bonus integer := 0; v_tip integer := 0; v_cups_total integer;
  v_stamp integer := 0;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 or char_length(p_idempotency_key) > 128 then
    raise exception 'Invalid idempotency key';
  end if;

  select * into v_existing from public.reward_redemptions where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.player_id <> p_player_id or v_existing.menu_item_id is distinct from p_menu_item_id then
      raise exception 'Idempotency key conflict';
    end if;
    return jsonb_build_object(
      'order_id', v_existing.id, 'reference_code', v_existing.reference_code,
      'status', v_existing.status::text, 'coin_cost', v_existing.coin_cost,
      'balance', (select coalesce(sum(delta_cc), 0) from public.coin_transactions where player_id = p_player_id),
      'item_name', v_existing.admin_note, 'replayed', true,
      'streak_bonus', 0, 'tip_cc', 0, 'stamp', 0);
  end if;

  perform 1 from public.profiles where user_id = p_player_id and account_status = 'active' for update;
  if not found then raise exception 'Player is not eligible'; end if;

  select * into v_item from public.arcade_menu_items where id = p_menu_item_id and is_enabled for update;
  if not found then raise exception 'Menu item is unavailable'; end if;

  select coalesce(sum(delta_cc), 0) into v_balance from public.coin_transactions where player_id = p_player_id;
  if v_balance < v_item.price_cc then raise exception 'Insufficient Christmas Coins'; end if;

  v_reference := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  -- pending: the owner confirms. resolved_at stays null until the decision is made.
  insert into public.reward_redemptions(reference_code, player_id, reward_id, coin_cost, idempotency_key,
                                        status, resolved_at, kind, menu_item_id, admin_note)
  values (v_reference, p_player_id, null, v_item.price_cc, p_idempotency_key,
          'pending', null, 'cafe', v_item.id, v_item.name_th)
  returning id into v_order_id;

  if v_item.price_cc > 0 then
    insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_menu_item_id, description_th, idempotency_key)
    values (p_player_id, 'reward_purchase', -v_item.price_cc, v_item.id,
            'คาเฟ่: ' || v_item.name_th, 'cafe:' || p_idempotency_key);
  end if;

  -- first cup of the day → barista bonus, scaled by the streak (counted on confirmed cups)
  select max((requested_at at time zone 'Asia/Bangkok')::date) into v_last
    from public.reward_redemptions where player_id = p_player_id and kind = 'cafe'
      and status in ('approved','collected') and id <> v_order_id;
  v_first_today := v_last is null or v_last < v_today;
  if v_last is not null and v_last < v_today then
    for v_streak_bonus in 0..40 loop
      exit when not exists (select 1 from public.reward_redemptions
        where player_id = p_player_id and kind = 'cafe' and status in ('approved','collected') and id <> v_order_id
          and (requested_at at time zone 'Asia/Bangkok')::date = v_last - v_streak_bonus);
      v_streak := v_streak + 1;
    end loop;
  end if;
  if v_first_today and v_item.streak_bonus_cc > 0 then
    v_streak_bonus := least(v_item.streak_bonus_cc + least(v_streak, 7), 20);
    insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_menu_item_id, description_th, idempotency_key)
    values (p_player_id, 'admin_adjustment', v_streak_bonus, v_item.id,
            'บาริสต้า: โบนัสแก้วแรกของวัน · สตรีค ' || v_streak || ' วัน', 'cafe-streak:' || p_idempotency_key);
  else
    v_streak_bonus := 0;
  end if;

  -- barista tip: a small, capped share of the price comes back
  if v_item.price_cc > 0 and v_item.tip_ratio > 0 then
    v_tip := floor(v_item.price_cc * v_item.tip_ratio)::integer;
    if v_tip > 0 then
      insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_menu_item_id, description_th, idempotency_key)
      values (p_player_id, 'admin_adjustment', v_tip, v_item.id,
              'บาริสต้า: ทิปคืน ' || v_item.name_th, 'cafe-tip:' || p_idempotency_key);
    end if;
  else
    v_tip := 0;
  end if;

  -- loyalty stamp card: every 10th CONFIRMED cup is on the house
  select count(*) into v_cups_total from public.reward_redemptions
   where player_id = p_player_id and kind = 'cafe' and status in ('approved','collected') and id <> v_order_id;
  v_cups_total := v_cups_total + 1;
  v_stamp := v_cups_total % 10;
  if v_stamp = 0 and v_item.price_cc > 0 then
    insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_menu_item_id, description_th, idempotency_key)
    values (p_player_id, 'admin_adjustment', v_item.price_cc, v_item.id,
            'บัตรสะสมแก้ว: ครบ 10 แก้ว แก้วนี้ฟรี', 'cafe-stamp:' || p_idempotency_key);
  end if;

  return jsonb_build_object(
    'order_id', v_order_id, 'reference_code', v_reference, 'status', 'pending',
    'coin_cost', v_item.price_cc,
    'balance', (select coalesce(sum(delta_cc), 0) from public.coin_transactions where player_id = p_player_id),
    'item_name', v_item.name_th, 'replayed', false,
    'streak_bonus', v_streak_bonus, 'tip_cc', v_tip,
    'stamp', v_stamp, 'stamp_full', v_stamp = 0, 'cups_total', v_cups_total,
    'first_cup_today', v_first_today, 'streak_days', v_streak);
end;
$function$;
revoke all on function public.arcade_order_drink(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.arcade_order_drink(uuid, uuid, text) to service_role;

-- 6. status counts only confirmed cups ---------------------------------------------------------
create or replace function public.arcade_cafe_status(p_player_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_streak integer := 0; v_last date; v_cups integer; v_cups_total integer;
  v_secret_id uuid; v_pending integer;
begin
  if p_player_id is null then raise exception 'Player is required'; end if;

  select count(*) into v_cups_total from public.reward_redemptions
   where player_id = p_player_id and kind = 'cafe' and status in ('approved','collected');

  select max((requested_at at time zone 'Asia/Bangkok')::date) into v_last
    from public.reward_redemptions where player_id = p_player_id and kind = 'cafe' and status in ('approved','collected');
  if v_last is not null and v_last >= v_today - 1 then
    for v_cups in 0..40 loop
      exit when not exists (select 1 from public.reward_redemptions
        where player_id = p_player_id and kind = 'cafe' and status in ('approved','collected')
          and (requested_at at time zone 'Asia/Bangkok')::date = v_last - v_cups);
      v_streak := v_streak + 1;
    end loop;
  end if;

  select count(*) into v_cups from public.reward_redemptions
   where player_id = p_player_id and kind = 'cafe' and status in ('approved','collected')
     and (requested_at at time zone 'Asia/Bangkok')::date = v_today;

  select count(*) into v_pending from public.reward_redemptions
   where player_id = p_player_id and kind = 'cafe' and status = 'pending';

  select id into v_secret_id from public.arcade_menu_items where is_secret and is_enabled limit 1;

  return jsonb_build_object(
    'today', v_today,
    'cups_today', v_cups,
    'cups_total', v_cups_total,
    'streak_days', v_streak,
    'first_cup_today', v_cups = 0,
    'pending_orders', v_pending,
    'secret_item_id', v_secret_id,
    'stamp_threshold', 10,
    'stamps_to_free', greatest(0, 10 - (v_cups_total % 10))
  );
end;
$function$;

-- 7. owner decision on an order ----------------------------------------------------------------
-- confirm : pending → approved (the cup is now counted in the streak / stamp card)
-- reject  : pending → rejected + full refund of the price (tip / streak bonus / stamp stay with the
--           player; they were paid by the barista, not for the drink)
create or replace function public.arcade_cafe_resolve_order(p_actor_id uuid, p_order_id uuid, p_decision text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare
  v_order public.reward_redemptions%rowtype;
  v_role text; v_status public.arcade_player_status;
  v_decision text := lower(coalesce(p_decision, ''));
begin
  select role, account_status into v_role, v_status from public.profiles where user_id = p_actor_id;
  if v_role is null then raise exception 'actor profile not found'; end if;
  if v_status <> 'active' or v_role not in ('admin','cafe_owner') then
    raise exception 'not a cafe manager';
  end if;
  if v_decision not in ('confirm','reject') then raise exception 'invalid decision'; end if;

  select * into v_order from public.reward_redemptions where id = p_order_id and kind = 'cafe' for update;
  if v_order.id is null then raise exception 'order not found'; end if;
  if v_order.status <> 'pending' then raise exception 'order already resolved'; end if;

  if v_decision = 'confirm' then
    update public.reward_redemptions set status = 'approved', resolved_at = now() where id = p_order_id;
  else
    update public.reward_redemptions set status = 'rejected', resolved_at = now() where id = p_order_id;
    if v_order.coin_cost > 0 then
      insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_menu_item_id, description_th, idempotency_key)
      values (v_order.player_id, 'refund', v_order.coin_cost, v_order.menu_item_id,
              'คาเฟ่: คืน CC ออเดอร์ ' || v_order.reference_code, 'cafe-refund:' || v_order.id::text);
    end if;
  end if;

  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
  values (p_actor_id, 'cafe_order_' || v_decision, 'reward_redemption', p_order_id::text,
          jsonb_build_object('reference_code', v_order.reference_code,
                             'player_id', v_order.player_id,
                             'coin_cost', v_order.coin_cost,
                             'refunded', v_decision = 'reject'));

  return jsonb_build_object('order_id', p_order_id, 'reference_code', v_order.reference_code,
                            'status', case when v_decision = 'confirm' then 'approved' else 'rejected' end,
                            'refunded_cc', case when v_decision = 'reject' then v_order.coin_cost else 0 end);
end;
$function$;
revoke all on function public.arcade_cafe_resolve_order(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.arcade_cafe_resolve_order(uuid, uuid, text) to service_role;

-- 8. menu management ---------------------------------------------------------------------------
create or replace function public.arcade_cafe_save_item(p_actor_id uuid, p_item jsonb)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare
  v_role text; v_status public.arcade_player_status;
  v_id uuid; v_slug text; v_name text; v_desc text; v_price integer;
  v_category text; v_icon text; v_enabled boolean; v_order integer;
  v_secret boolean; v_streak integer; v_tip numeric;
  v_before public.arcade_menu_items%rowtype;
  v_saved public.arcade_menu_items%rowtype;
  v_is_new boolean := false;
begin
  select role, account_status into v_role, v_status from public.profiles where user_id = p_actor_id;
  if v_role is null or v_status <> 'active' or v_role not in ('admin','cafe_owner') then
    raise exception 'not a cafe manager';
  end if;

  v_id := nullif(p_item->>'id','')::uuid;
  v_name := btrim(coalesce(p_item->>'name_th',''));
  v_desc := btrim(coalesce(p_item->>'description_th',''));
  v_price := coalesce((p_item->>'price_cc')::integer, -1);
  v_category := btrim(coalesce(p_item->>'category','coffee'));
  v_icon := btrim(coalesce(p_item->>'icon_key','cup'));
  v_enabled := coalesce((p_item->>'is_enabled')::boolean, true);
  v_order := coalesce((p_item->>'sort_order')::integer, 100);
  v_secret := coalesce((p_item->>'is_secret')::boolean, false);
  v_streak := coalesce((p_item->>'streak_bonus_cc')::integer, 0);
  v_tip := coalesce((p_item->>'tip_ratio')::numeric, 0.1);
  v_slug := lower(btrim(coalesce(p_item->>'slug','')));

  if char_length(v_name) < 2 or char_length(v_name) > 40 then raise exception 'invalid name'; end if;
  if char_length(v_desc) > 160 then raise exception 'invalid description'; end if;
  if v_price < 0 or v_price > 999 then raise exception 'invalid price'; end if;
  if v_category not in ('coffee','tea','cocoa','other') then raise exception 'invalid category'; end if;
  if v_icon not in ('cup','latte','tea','cocoa') then raise exception 'invalid icon'; end if;
  if v_order < 0 or v_order > 9999 then raise exception 'invalid sort order'; end if;
  if v_streak < 0 or v_streak > 20 then raise exception 'invalid streak bonus'; end if;
  if v_tip < 0 or v_tip > 0.5 then raise exception 'invalid tip ratio'; end if;

  if v_id is null then
    v_is_new := true;
    -- slug is the stable key: derive it when the owner does not type one.
    if v_slug = '' or v_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then
      v_slug := 'drink-' || substr(replace(gen_random_uuid()::text,'-',''), 1, 8);
    end if;
    insert into public.arcade_menu_items (slug, name_th, description_th, price_cc, category, icon_key,
                                          is_enabled, sort_order, is_secret, streak_bonus_cc, tip_ratio)
    values (v_slug, v_name, v_desc, v_price, v_category, v_icon, v_enabled, v_order, v_secret, v_streak, v_tip)
    returning * into v_saved;
  else
    select * into v_before from public.arcade_menu_items where id = v_id for update;
    if v_before.id is null then raise exception 'item not found'; end if;
    update public.arcade_menu_items
       set name_th = v_name, description_th = v_desc, price_cc = v_price, category = v_category,
           icon_key = v_icon, is_enabled = v_enabled, sort_order = v_order, is_secret = v_secret,
           streak_bonus_cc = v_streak, tip_ratio = v_tip, updated_at = now()
     where id = v_id
     returning * into v_saved;
  end if;

  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
  values (p_actor_id, case when v_is_new then 'cafe_item_create' else 'cafe_item_update' end,
          'arcade_menu_item', v_saved.id::text,
          jsonb_build_object('before', case when v_is_new then null else to_jsonb(v_before) end,
                             'after', to_jsonb(v_saved)));

  return to_jsonb(v_saved);
end;
$function$;
revoke all on function public.arcade_cafe_save_item(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.arcade_cafe_save_item(uuid, jsonb) to service_role;

comment on function public.arcade_cafe_save_item(uuid, jsonb) is 'Café owner/admin creates or edits a menu item; audited.';
comment on function public.arcade_cafe_resolve_order(uuid, uuid, text) is 'Café owner/admin confirms or rejects a pending drink order; reject refunds.';
