-- Three "make the site less boring" features, all server-authoritative:
--
--   1. arcade_live_feed  — a tiny event log the site subscribes to (Realtime) so a score, order or
--      signup can pop up as a live card instead of waiting for a refresh.
--   2. arcade_tree_decorations — one shared office Christmas tree everyone decorates together.
--   3. arcade_gift_state + arcade_badges — a daily gift box and permanent badges shown on the profile.
--
-- Everything that awards coins goes through a SECURITY DEFINER function that checks the caller,
-- enforces one-per-day / one-per-tree rules, and writes the ledger + the feed row in one place.

/* ------------------------------------------------------------------ 1. live feed ---------- */
create table if not exists public.arcade_live_feed (
  id bigserial primary key,
  kind text not null check (kind in ('score', 'order', 'signup', 'tree', 'badge', 'level')),
  player_id uuid references public.profiles(user_id) on delete set null,
  nickname text,
  message text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists arcade_live_feed_created_idx on public.arcade_live_feed (created_at desc);

alter table public.arcade_live_feed enable row level security;
revoke all on public.arcade_live_feed from anon, authenticated;
grant select on public.arcade_live_feed to authenticated, service_role;

drop policy if exists arcade_live_feed_read on public.arcade_live_feed;
create policy arcade_live_feed_read on public.arcade_live_feed
  for select to authenticated using (true);

-- Realtime: the browser subscribes to INSERTs on this table.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'arcade_live_feed'
  ) then
    alter publication supabase_realtime add table public.arcade_live_feed;
  end if;
end $$;

/* ------------------------------------------------------- 2. the shared office tree ---------- */
create table if not exists public.arcade_tree_decorations (
  id bigserial primary key,
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  ornament text not null check (ornament in ('star', 'ball', 'candy', 'light', 'bell', 'gift')),
  slot int not null check (slot between 0 and 59),
  created_at timestamptz not null default now(),
  unique (player_id, ornament)
);
create index if not exists arcade_tree_slot_idx on public.arcade_tree_decorations (slot);

alter table public.arcade_tree_decorations enable row level security;
revoke all on public.arcade_tree_decorations from anon, authenticated;
grant select on public.arcade_tree_decorations to authenticated, service_role;

drop policy if exists arcade_tree_read on public.arcade_tree_decorations;
create policy arcade_tree_read on public.arcade_tree_decorations
  for select to authenticated using (true);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'arcade_tree_decorations'
  ) then
    alter publication supabase_realtime add table public.arcade_tree_decorations;
  end if;
end $$;

create or replace function public.arcade_decorate_tree(p_ornament text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
  v_slot int;
  v_name text;
  v_total int;
begin
  if v_uid is null then
    raise exception 'ยังไม่ได้เข้าสู่ระบบ' using errcode = '28000';
  end if;
  if p_ornament not in ('star', 'ball', 'candy', 'light', 'bell', 'gift') then
    raise exception 'ของตกแต่งไม่ถูกต้อง' using errcode = '22023';
  end if;
  if exists (select 1 from public.arcade_tree_decorations where player_id = v_uid and ornament = p_ornament) then
    raise exception 'คุณวางของชิ้นนี้บนต้นไม้แล้ว' using errcode = '23505';
  end if;

  -- Pick a free slot deterministically-ish; the tree has 60 hanging spots.
  select s into v_slot
  from generate_series(0, 59) s
  where not exists (select 1 from public.arcade_tree_decorations d where d.slot = s)
  order by random()
  limit 1;
  if v_slot is null then
    raise exception 'ต้นไม้เต็มแล้ว ขอบคุณทุกคน!' using errcode = '23514';
  end if;

  insert into public.arcade_tree_decorations (player_id, ornament, slot) values (v_uid, p_ornament, v_slot);
  select nickname into v_name from public.profiles where user_id = v_uid;
  select count(*) into v_total from public.arcade_tree_decorations;

  insert into public.arcade_live_feed (kind, player_id, nickname, message, meta)
  values ('tree', v_uid, v_name,
          coalesce(v_name, 'มีคน') || ' แขวน' || case p_ornament
            when 'star' then 'ดาว'
            when 'ball' then 'ลูกบอล'
            when 'candy' then 'ลูกกวาด'
            when 'light' then 'ไฟกระพริบ'
            when 'bell' then 'กระดิ่ง'
            else 'ของขวัญ' end || 'บนต้นไม้',
          jsonb_build_object('ornament', p_ornament, 'slot', v_slot, 'total', v_total));

  return jsonb_build_object('ok', true, 'slot', v_slot, 'total', v_total);
end;
$$;

/* ---------------------------------------------------- 3a. the daily gift box ------------------ */
create table if not exists public.arcade_gift_state (
  player_id uuid primary key references public.profiles(user_id) on delete cascade,
  last_opened_on date,
  streak int not null default 0,
  total_opened int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.arcade_gift_state enable row level security;
revoke all on public.arcade_gift_state from anon, authenticated;
grant select on public.arcade_gift_state to authenticated, service_role;

drop policy if exists arcade_gift_read_own on public.arcade_gift_state;
create policy arcade_gift_read_own on public.arcade_gift_state
  for select to authenticated using (player_id = auth.uid());

/* ------------------------------------------------------------- 3b. badges -------------------- */
create table if not exists public.arcade_badges (
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  badge text not null,
  earned_at timestamptz not null default now(),
  primary key (player_id, badge)
);

alter table public.arcade_badges enable row level security;
revoke all on public.arcade_badges from anon, authenticated;
grant select on public.arcade_badges to authenticated, service_role;

drop policy if exists arcade_badges_read on public.arcade_badges;
create policy arcade_badges_read on public.arcade_badges
  for select to authenticated using (true);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'arcade_badges'
  ) then
    alter publication supabase_realtime add table public.arcade_badges;
  end if;
end $$;

/* Award a badge once and announce it. Callers are the functions below and the score RPC. */
create or replace function public.arcade_award_badge(p_player uuid, p_badge text)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_inserted boolean := false;
  v_name text;
begin
  insert into public.arcade_badges (player_id, badge) values (p_player, p_badge)
  on conflict do nothing;
  v_inserted := found;
  if v_inserted then
    select nickname into v_name from public.profiles where user_id = p_player;
    insert into public.arcade_live_feed (kind, player_id, nickname, message, meta)
    values ('badge', p_player, v_name, coalesce(v_name, 'มีคน') || ' ได้ป้ายใหม่', jsonb_build_object('badge', p_badge));
  end if;
  return v_inserted;
end;
$$;
revoke all on function public.arcade_award_badge(uuid, text) from anon, authenticated;

/* Open today's gift: one per Bangkok day, a streak, coins or a badge. */
create or replace function public.arcade_open_gift()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_last date;
  v_streak int;
  v_roll int;
  v_reward text;
  v_coins int := 0;
  v_badge text := null;
  v_name text;
begin
  if v_uid is null then
    raise exception 'ยังไม่ได้เข้าสู่ระบบ' using errcode = '28000';
  end if;

  select last_opened_on, streak into v_last, v_streak
  from public.arcade_gift_state where player_id = v_uid for update;

  if v_last = v_today then
    raise exception 'วันนี้เปิดกล่องแล้ว กลับมาใหม่พรุ่งนี้' using errcode = '23505';
  end if;

  v_streak := case when v_last = v_today - 1 then coalesce(v_streak, 0) + 1 else 1 end;

  -- Weighted roll: coins most of the time, a badge on a hot streak or a lucky 1-in-12.
  v_roll := floor(random() * 100)::int;
  if v_roll < 8 then
    v_coins := 40 + floor(random() * 21)::int;   -- 40..60
    v_reward := 'coins';
  elsif v_roll < 18 then
    v_coins := 20 + floor(random() * 21)::int;   -- 20..40
    v_reward := 'coins';
  elsif v_roll < 26 then
    v_coins := 10;
    v_reward := 'coins';
  elsif v_roll < 30 and v_streak >= 3 then
    v_badge := 'streak-3';
    v_reward := 'badge';
  elsif v_roll < 34 then
    v_badge := 'lucky-box';
    v_reward := 'badge';
  else
    v_coins := 5 + floor(random() * 11)::int;    -- 5..15
    v_reward := 'coins';
  end if;

  if v_coins > 0 then
    insert into public.coin_transactions
      (player_id, transaction_type, delta_cc, description_th, idempotency_key, created_by, created_at)
    values
      (v_uid, 'daily_login', v_coins, 'กล่องของขวัญประจำวัน',
       'daily_gift:' || v_uid::text || ':' || v_today::text, v_uid, now());
  end if;

  insert into public.arcade_gift_state (player_id, last_opened_on, streak, total_opened, updated_at)
  values (v_uid, v_today, v_streak, 1, now())
  on conflict (player_id) do update
    set last_opened_on = excluded.last_opened_on,
        streak = excluded.streak,
        total_opened = public.arcade_gift_state.total_opened + 1,
        updated_at = now();

  select nickname into v_name from public.profiles where user_id = v_uid;
  insert into public.arcade_live_feed (kind, player_id, nickname, message, meta)
  values ('level', v_uid, v_name,
          coalesce(v_name, 'มีคน') || ' เปิดกล่องของขวัญได้ ' || case when v_coins > 0 then v_coins || ' CC' else 'ป้ายพิเศษ' end,
          jsonb_build_object('reward', v_reward, 'coins', v_coins, 'badge', v_badge, 'streak', v_streak));

  if v_badge is not null then
    perform public.arcade_award_badge(v_uid, v_badge);
  end if;
  perform public.arcade_award_badge(v_uid, 'first-gift');
  if v_streak >= 3 then perform public.arcade_award_badge(v_uid, 'streak-3'); end if;

  return jsonb_build_object('ok', true, 'reward', v_reward, 'coins', v_coins, 'badge', v_badge, 'streak', v_streak);
end;
$$;

/* ------------------------------------------------------- 4. feed rows from real activity ------ */
-- A confirmed score shows up on the live rail without any client cooperation.
create or replace function public.arcade_feed_score()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_name text;
begin
  if new.status::text not in ('validated', 'accepted', 'scored', 'confirmed') then
    return new;
  end if;
  begin
    select nickname into v_name from public.profiles where user_id = new.player_id;
    insert into public.arcade_live_feed (kind, player_id, nickname, message, meta)
    values ('score', new.player_id, v_name,
            coalesce(v_name, 'มีคน') || ' ทำได้ ' || new.score || ' แต้ม',
            jsonb_build_object('game', new.game_id, 'score', new.score));
  exception when others then
    raise warning 'arcade_feed_score skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists arcade_feed_score_trg on public.game_scores;
create trigger arcade_feed_score_trg
after insert on public.game_scores
for each row execute function public.arcade_feed_score();

/* Grants: the functions are the only write path, and only signed-in players may call them. */
revoke all on function public.arcade_decorate_tree(text) from anon;
revoke all on function public.arcade_open_gift() from anon;
grant execute on function public.arcade_decorate_tree(text) to authenticated, service_role;
grant execute on function public.arcade_open_gift() to authenticated, service_role;

-- Keep the feed small: drop anything older than two days. Called opportunistically by the feed read.
create or replace function public.arcade_trim_feed()
returns void
language sql
security definer
set search_path to 'public', 'pg_temp'
as $$
  delete from public.arcade_live_feed where created_at < now() - interval '2 days';
$$;
