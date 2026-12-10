-- ---------------------------------------------------------------------------------------------
-- Profile identity: avatar presets + unlockable frames (2026-12-10)
--
-- Product decision (owner, 2026-12-10): the profile should carry more of who the player is WITHOUT
-- letting anyone upload images (no storage bucket, no moderation, no external CDN). So:
--   * `profiles.avatar` keeps its meaning but now stores a PRESET KEY (snowflake, tree, gift …)
--     instead of an emoji string. The site has been emoji-free since the unslop pass, so emoji
--     avatars were the wrong vocabulary; legacy emoji values are mapped to the closest preset.
--   * `profiles.frame` stores a frame key that is only ever written by the server: the player picks
--     a frame they have UNLOCKED, and the trigger below refuses anything else. Nothing here mints
--     coins — frames are cosmetic only.
--
-- This migration does not seed players, coins, scores or redemptions. It only adds two columns, a
-- preset table, the unlock rule and the frame catalogue.
-- ---------------------------------------------------------------------------------------------

-- 1. Generated (emoji) columns are gone for good; the canonical values are the keys in
--    public.arcade_avatar_presets.
create table if not exists public.arcade_avatar_presets (
  key text primary key,
  label_th text not null,
  min_cc integer not null default 0,
  achievement_id text references public.achievements(id) on delete set null,
  sort_order integer not null default 0
);

insert into public.arcade_avatar_presets (key, label_th, min_cc, achievement_id, sort_order) values
  ('snowflake', 'เกล็ดหิมะ',      0,    null,                10),
  ('gift',      'ของขวัญ',        0,    null,                20),
  ('tree',      'ต้นคริสต์มาส',   0,    null,                30),
  ('bell',      'กระดิ่ง',        0,    null,                40),
  ('star',      'ดาว',            0,    null,                50),
  ('hat',       'หมวกซานต้า',     0,    null,                60),
  ('antlers',   'เขากวาง',        50,   null,                70),
  ('glasses',   'แว่นกันแดด',     100,  null,                80),
  ('trophy',    'ถ้วยรางวัล',     0,    'first-game',        90),
  ('medal',     'เหรียญเกียรติ',  0,    'five-plays',        100),
  ('cards',     'การ์ดคู่',       0,    'memory-master',     110),
  ('wheel',     'วงล้อ',          0,    'quiz-star-10',      120),
  ('shield',    'โล่ห์',          0,    'leaderboard-entry', 130),
  ('sparkle',   'ประกาย',         0,    'all-eight-games',   140)
on conflict (key) do update
  set label_th = excluded.label_th,
      min_cc = excluded.min_cc,
      achievement_id = excluded.achievement_id,
      sort_order = excluded.sort_order;

alter table public.arcade_avatar_presets enable row level security;
drop policy if exists avatar_presets_read on public.arcade_avatar_presets;
create policy avatar_presets_read on public.arcade_avatar_presets for select to authenticated using (true);

-- 2. Frames: purely cosmetic, each one has a requirement the trigger enforces.
create table if not exists public.arcade_avatar_frames (
  key text primary key,
  label_th text not null,
  min_cc integer not null default 0,
  achievement_id text references public.achievements(id) on delete set null,
  require_rank1 boolean not null default false,
  sort_order integer not null default 0
);

insert into public.arcade_avatar_frames (key, label_th, min_cc, achievement_id, require_rank1, sort_order) values
  ('none',      'ไม่มีกรอบ',            0,    null,                 false, 10),
  ('pine',      'กรอบต้นสน',            0,    null,                 false, 20),
  ('brass',     'กรอบทองเหลือง',        100,  null,                 false, 30),
  ('trophy',    'กรอบถ้วยรางวัล',       0,    'first-game',         false, 40),
  ('five',      'กรอบผู้ช่วยซานต้า',    0,    'five-plays',         false, 50),
  ('champion',  'กรอบแชมป์',            0,    'leaderboard-entry',  false, 60),
  ('all-eight', 'กรอบครบแปดเกม',        0,    'all-eight-games',    false, 70),
  ('gold',      'กรอบทองคำ',            250,  'verified-reward',    false, 80)
on conflict (key) do update
  set label_th = excluded.label_th,
      min_cc = excluded.min_cc,
      achievement_id = excluded.achievement_id,
      require_rank1 = excluded.require_rank1,
      sort_order = excluded.sort_order;

alter table public.arcade_avatar_frames enable row level security;
drop policy if exists avatar_frames_read on public.arcade_avatar_frames;
create policy avatar_frames_read on public.arcade_avatar_frames for select to authenticated using (true);

-- 3. profiles.avatar: migrate any stored emoji to a preset key, then constrain to the catalogue.
alter table public.profiles add column if not exists frame text not null default 'none';

update public.profiles set avatar = case avatar
    when '🎅' then 'hat'
    when '🎄' then 'tree'
    when '🎁' then 'gift'
    when '❄️' then 'snowflake'
    when '❄'  then 'snowflake'
    when '⭐' then 'star'
    when '🔔' then 'bell'
    when '🏆' then 'trophy'
    when '🏅' then 'medal'
    else 'snowflake'
  end
 where avatar is null or avatar !~ '^[a-z-]{2,20}$';

-- Normalise empty strings as well.
update public.profiles set avatar = 'snowflake' where avatar = '';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_avatar_preset_fk'
  ) then
    alter table public.profiles
      add constraint profiles_avatar_preset_fk
      foreign key (avatar) references public.arcade_avatar_presets(key)
      on update cascade on delete restrict;
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_frame_fk'
  ) then
    alter table public.profiles
      add constraint profiles_frame_fk
      foreign key (frame) references public.arcade_avatar_frames(key)
      on update cascade on delete restrict;
  end if;
end $$;

-- The old emoji length check no longer applies (keys are short words).
alter table public.profiles drop constraint if exists profiles_avatar_check;

-- 4. The unlock rule. `frame` can only change to a frame the player has earned; `avatar` must be a
--    preset they have earned. Balance is read from the immutable ledger, achievements from
--    player_achievements, and the rank-1 requirement from the overall leaderboard snapshot.
create or replace function public.arcade_avatar_unlocked(p_player_id uuid, p_achievement_id text, p_min_cc integer)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_balance bigint;
  v_has boolean;
begin
  if p_min_cc is null or p_min_cc <= 0 then
    v_balance := 0;
  else
    select coalesce(sum(delta_cc), 0) into v_balance from public.coin_transactions where player_id = p_player_id;
  end if;

  if p_achievement_id is null then
    v_has := true;
  else
    select exists (
      select 1 from public.player_achievements
       where player_id = p_player_id and achievement_id = p_achievement_id and unlocked_at is not null
    ) into v_has;
  end if;

  return v_has and v_balance >= coalesce(p_min_cc, 0);
end;
$$;

create or replace function public.arcade_guard_profile_cosmetics()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_preset public.arcade_avatar_presets%rowtype;
  v_frame public.arcade_avatar_frames%rowtype;
  v_rank1 boolean := false;
begin
  -- Server-side writers (service_role/postgres) are not restricted; this guard is about players.
  if current_user in ('postgres', 'service_role') then return new; end if;

  if new.avatar is distinct from old.avatar then
    select * into v_preset from public.arcade_avatar_presets where key = new.avatar;
    if not found then raise exception 'ไม่พบไอคอนนี้'; end if;
    if not public.arcade_avatar_unlocked(old.user_id, v_preset.achievement_id, v_preset.min_cc) then
      raise exception 'ยังไม่ปลดล็อกไอคอนนี้';
    end if;
  end if;

  if new.frame is distinct from old.frame then
    select * into v_frame from public.arcade_avatar_frames where key = new.frame;
    if not found then raise exception 'ไม่พบกรอบนี้'; end if;
    if not public.arcade_avatar_unlocked(old.user_id, v_frame.achievement_id, v_frame.min_cc) then
      raise exception 'ยังไม่ปลดล็อกกรอบนี้';
    end if;
    if v_frame.require_rank1 then
      select exists (
        select 1 from public.leaderboard_snapshots
         where player_id = old.user_id and rank = 1 and period_type = 'overall' and period_start is null
      ) into v_rank1;
      if not v_rank1 then raise exception 'กรอบนี้ต้องเป็นอันดับ 1 ของตารางคะแนน'; end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists arcade_profile_cosmetics_guard on public.profiles;
create trigger arcade_profile_cosmetics_guard
  before update on public.profiles
  for each row execute function public.arcade_guard_profile_cosmetics();

-- 5. Public cards keep exposing nickname + avatar (now a preset key) + frame, because the whole
--    point of a frame is that other players see it on the board.
drop function if exists public.arcade_public_player_cards(uuid[]);
create function public.arcade_public_player_cards(p_player_ids uuid[])
returns table (player_id uuid, nickname text, avatar text, frame text)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.user_id, p.nickname, p.avatar, p.frame
  from public.profiles p
  where p.user_id = any(p_player_ids) and p.account_status = 'active';
$$;

revoke all on function public.arcade_public_player_cards(uuid[]) from public, anon;
grant execute on function public.arcade_public_player_cards(uuid[]) to authenticated;

revoke all on function public.arcade_avatar_unlocked(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.arcade_guard_profile_cosmetics() from public, anon, authenticated;
grant execute on function public.arcade_avatar_unlocked(uuid, text, integer) to service_role;
