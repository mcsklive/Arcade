-- Café (owner request 2026-12-10): drinks are ordered with Christmas Coins, unlimited repeats.
-- Applied live through the Supabase connector as three migrations:
--   cafe_menu_and_order_rpc, cafe_rows_allow_null_fks, cafe_order_reference_without_pgcrypto,
--   plus cafe_order_restore_balance_guard (the final arcade_order_drink definition below).
-- This file is the consolidated record; the function body here is the one running in production.

create table if not exists public.arcade_menu_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_th text not null,
  description_th text,
  price_cc integer not null check (price_cc >= 0),
  category text not null default 'coffee',
  icon_key text not null default 'cup',
  is_enabled boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.arcade_menu_items enable row level security;
drop policy if exists arcade_menu_items_public_read on public.arcade_menu_items;
create policy arcade_menu_items_public_read on public.arcade_menu_items for select to anon, authenticated using (is_enabled);

-- Café orders reuse reward_redemptions: kind='cafe', reward_id null, menu_item_id set.
alter table public.reward_redemptions add column if not exists kind text not null default 'reward';
alter table public.reward_redemptions add column if not exists menu_item_id uuid references public.arcade_menu_items(id);
alter table public.reward_redemptions alter column reward_id drop not null;
alter table public.reward_redemptions drop constraint if exists reward_redemptions_kind_target;
alter table public.reward_redemptions add constraint reward_redemptions_kind_target check (
  (kind = 'reward' and menu_item_id is null and reward_id is not null)
  or (kind = 'cafe' and menu_item_id is not null and reward_id is null)
);
drop index if exists public.reward_redemptions_one_per_reward;
create unique index reward_redemptions_one_per_reward on public.reward_redemptions (player_id, reward_id)
  where status <> 'cancelled' and kind = 'reward' and requested_at >= '2026-12-10 00:00:00+00';
create index if not exists reward_redemptions_cafe_recent_idx on public.reward_redemptions (player_id, requested_at desc) where kind = 'cafe';

-- Ledger rows for drinks point at the menu item (rewards FK must not be abused).
alter table public.coin_transactions alter column related_reward_id drop not null;
alter table public.coin_transactions drop constraint if exists coin_transactions_reward_fk;
alter table public.coin_transactions add constraint coin_transactions_reward_fk
  foreign key (related_reward_id) references public.rewards(id) on delete set null not valid;
alter table public.coin_transactions add column if not exists related_menu_item_id uuid references public.arcade_menu_items(id) on delete set null;

create or replace function public.arcade_order_drink(p_player_id uuid, p_menu_item_id uuid, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare
  v_existing public.reward_redemptions%rowtype;
  v_item public.arcade_menu_items%rowtype;
  v_balance bigint; v_order_id uuid; v_reference text;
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
      'item_name', v_existing.admin_note, 'replayed', true);
  end if;

  -- Lock the profile row so two concurrent orders cannot both pass the balance check.
  perform 1 from public.profiles where user_id = p_player_id and account_status = 'active' for update;
  if not found then raise exception 'Player is not eligible'; end if;

  select * into v_item from public.arcade_menu_items where id = p_menu_item_id and is_enabled for update;
  if not found then raise exception 'Menu item is unavailable'; end if;

  select coalesce(sum(delta_cc), 0) into v_balance from public.coin_transactions where player_id = p_player_id;
  if v_balance < v_item.price_cc then raise exception 'Insufficient Christmas Coins'; end if;

  -- gen_random_bytes lives in extensions and is not reachable with search_path=public: use the uuid.
  v_reference := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  insert into public.reward_redemptions(reference_code, player_id, reward_id, coin_cost, idempotency_key,
                                        status, resolved_at, kind, menu_item_id, admin_note)
  values (v_reference, p_player_id, null, v_item.price_cc, p_idempotency_key,
          'approved', now(), 'cafe', v_item.id, v_item.name_th)
  returning id into v_order_id;

  if v_item.price_cc > 0 then
    insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_menu_item_id, description_th, idempotency_key)
    values (p_player_id, 'reward_purchase', -v_item.price_cc, v_item.id,
            'คาเฟ่: ' || v_item.name_th, 'cafe:' || p_idempotency_key);
  end if;

  return jsonb_build_object(
    'order_id', v_order_id, 'reference_code', v_reference, 'status', 'approved',
    'coin_cost', v_item.price_cc, 'balance', v_balance - v_item.price_cc,
    'item_name', v_item.name_th, 'replayed', false);
end;
$function$;
revoke all on function public.arcade_order_drink(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.arcade_order_drink(uuid, uuid, text) to service_role;

insert into public.arcade_menu_items (slug, name_th, description_th, price_cc, category, icon_key, sort_order) values
  ('americano','อเมริกาโน่','เอสเปรสโซ่ผสมน้ำร้อน หอม เข้ม สะอาด',20,'coffee','cup',10),
  ('espresso','เอสเปรสโซ่','ช็อตเข้มข้นคั่วเข้ม กลิ่นกาแฟชัดเจน',18,'coffee','cup',20),
  ('latte','ลาเต้','เอสเปรสโซ่ผสมนมสด นุ่มกลมกล่อม',30,'coffee','latte',30),
  ('cappuccino','คาปูชิโน่','หอมนมหนานุ่ม โรยฟองนมหน้ากาแฟ',30,'coffee','latte',40),
  ('thai-tea','ชาไทย','ชาไทยหอมหวานมัน ใส่ถ้วยสไตล์คาเฟ่',28,'tea','tea',50),
  ('matcha','มัทฉะลาเต้','มัทฉะเข้มข้นผสมนม หอมหญ้าหวาน',35,'tea','tea',60),
  ('cocoa','โกโก้','โกโก้ร้อนหอมมัน หวานกลมกล่อม',32,'cocoa','cocoa',70),
  ('lemon-tea','ชามะนาว','ชาดำมะนาว กลิ่นมะนาวสด สดชื่น',22,'tea','tea',80)
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Follow-up (2026-12-11): barista extras. Applied live as cafe_daily_feature_and_tip.
--   streak bonus : first cup of a Bangkok day, +streak_bonus_cc (max +7 for the streak), cap 20
--   barista tip  : floor(price * tip_ratio) comes back on every cup
--   stamp card   : every 10th cup is refunded once (kind='cafe' count, server side)
--   daily pick   : is_secret marks the "เมนูลับ" cup; the "แนะนำวันนี้" pick is cosmetic in the client
-- ---------------------------------------------------------------------------------------------
alter table public.arcade_menu_items
  add column if not exists streak_bonus_cc integer not null default 0 check (streak_bonus_cc between 0 and 20),
  add column if not exists tip_ratio numeric(4,3) not null default 0.100 check (tip_ratio between 0 and 0.5),
  add column if not exists is_secret boolean not null default false;

drop policy if exists arcade_menu_items_authed_read on public.arcade_menu_items;
create policy arcade_menu_items_authed_read on public.arcade_menu_items for select to authenticated using (true);

-- arcade_cafe_status(p_player_id) returns today's cups, total cups, streak, the secret item id and the
-- stamp card position. arcade_order_drink(p_player_id, p_menu_item_id, p_idempotency_key) inserts the
-- order plus up to three ledger rows in the same transaction:
--   cafe:<key>            -price          (reward_purchase)
--   cafe-streak:<key>     +streak_bonus   (admin_adjustment, first cup of the day only)
--   cafe-tip:<key>        +tip            (admin_adjustment)
--   cafe-stamp:<key>      +price          (admin_adjustment, every 10th cup)
-- Both are service_role only; see supabase/functions/arcade-order-drink for the HTTP surface
-- ({action:"cafe-status"} or {menuItemId}).
