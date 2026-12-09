-- Christmas Office Arcade 2026 — Supabase/PostgreSQL foundation
-- Apply to a NEW Supabase project after review. This migration does not alter existing app tables.
-- Privileged writes are intentionally reserved for trusted Edge Functions/service_role.

create extension if not exists pgcrypto;

-- Idempotent enum declarations for safe re-application in development.
do $$ begin
  create type public.arcade_player_status as enum ('active', 'suspended');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.arcade_session_status as enum ('active', 'completed', 'expired', 'abandoned');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.arcade_score_status as enum ('validated', 'flagged', 'rejected');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.arcade_coin_type as enum ('game_reward', 'daily_login', 'mission_reward', 'achievement_reward', 'event_reward', 'reward_purchase', 'refund', 'admin_adjustment');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.arcade_redemption_status as enum ('pending', 'approved', 'ready_for_collection', 'collected', 'rejected', 'cancelled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.arcade_event_status as enum ('draft', 'scheduled', 'active', 'completed', 'cancelled');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null unique check (char_length(nickname) between 2 and 24),
  avatar text not null default '🎅' check (char_length(avatar) <= 32),
  role text not null default 'player' check (role in ('player', 'admin')),
  account_status public.arcade_player_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.games (
  id text primary key,
  title_th text not null,
  category text not null check (category in ('arcade', 'puzzle', 'quiz', 'racing', 'party', 'christmas_event')),
  description_th text not null default '',
  is_enabled boolean not null default true,
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  min_session_seconds integer not null default 0 check (min_session_seconds >= 0),
  max_session_seconds integer not null default 900 check (max_session_seconds between 1 and 7200),
  max_score bigint not null default 100000 check (max_score >= 0),
  completion_coin_reward integer not null default 0 check (completion_coin_reward between 0 and 10000),
  scoring_rules jsonb not null default '{}'::jsonb,
  available_from timestamptz,
  available_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (available_until is null or available_from is null or available_until > available_from)
);

create table if not exists public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  game_id text not null references public.games(id),
  status public.arcade_session_status not null default 'active',
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  client_metadata jsonb not null default '{}'::jsonb,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  check ((status = 'completed') = (completed_at is not null))
);

create table if not exists public.game_scores (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.game_sessions(id) on delete cascade,
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  game_id text not null references public.games(id),
  score bigint not null check (score >= 0),
  status public.arcade_score_status not null default 'flagged',
  validation_notes jsonb not null default '{}'::jsonb,
  idempotency_key text not null unique,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.coin_transactions (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  transaction_type public.arcade_coin_type not null,
  delta_cc integer not null check (delta_cc <> 0),
  related_game_id text references public.games(id),
  related_reward_id uuid,
  related_event_id uuid,
  description_th text not null default '',
  idempotency_key text not null unique,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.achievements (
  id text primary key,
  title_th text not null,
  description_th text not null,
  icon text not null default '🏅',
  reward_cc integer not null default 0 check (reward_cc between 0 and 10000),
  requirement jsonb not null default '{}'::jsonb,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.player_achievements (
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  achievement_id text not null references public.achievements(id),
  progress numeric(12,2) not null default 0 check (progress >= 0),
  unlocked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (player_id, achievement_id)
);

create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  title_th text not null,
  description_th text not null default '',
  mission_type text not null,
  requirement jsonb not null default '{}'::jsonb,
  reward_cc integer not null check (reward_cc between 0 and 10000),
  is_daily boolean not null default true,
  timezone text not null default 'Asia/Bangkok',
  starts_at timestamptz,
  ends_at timestamptz,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table if not exists public.mission_progress (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  mission_id uuid not null references public.missions(id) on delete cascade,
  period_key date not null default ((now() at time zone 'Asia/Bangkok')::date),
  progress numeric(12,2) not null default 0 check (progress >= 0),
  completed_at timestamptz,
  reward_claimed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (player_id, mission_id, period_key)
);

create table if not exists public.rewards (
  id uuid primary key default gen_random_uuid(),
  name_th text not null,
  description_th text not null default '',
  category text not null check (category in ('avatar', 'decoration', 'title', 'badge', 'effect', 'theme', 'physical')),
  coin_price integer not null check (coin_price >= 0),
  stock_remaining integer check (stock_remaining is null or stock_remaining >= 0),
  is_enabled boolean not null default true,
  image_url text,
  requires_collection boolean not null default false,
  available_from timestamptz,
  available_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (available_until is null or available_from is null or available_until > available_from)
);

create table if not exists public.reward_redemptions (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  reward_id uuid not null references public.rewards(id),
  coin_cost integer not null check (coin_cost >= 0),
  quantity integer not null default 1 check (quantity = 1),
  status public.arcade_redemption_status not null default 'pending',
  idempotency_key text not null unique,
  admin_note text,
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.arcade_events (
  id uuid primary key default gen_random_uuid(),
  title_th text not null,
  description_th text not null default '',
  game_ids text[] not null default '{}',
  status public.arcade_event_status not null default 'draft',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  eligibility jsonb not null default '{}'::jsonb,
  scoring_rules jsonb not null default '{}'::jsonb,
  reward_rules jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.event_participants (
  event_id uuid not null references public.arcade_events(id) on delete cascade,
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  score bigint not null default 0 check (score >= 0),
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id, player_id)
);

create table if not exists public.leaderboard_snapshots (
  id uuid primary key default gen_random_uuid(),
  period_type text not null check (period_type in ('overall', 'daily', 'weekly', 'single_game', 'quiz', 'event', 'most_played')),
  period_start timestamptz,
  period_end timestamptz,
  game_id text references public.games(id),
  event_id uuid references public.arcade_events(id),
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  rank integer not null check (rank > 0),
  score bigint not null check (score >= 0),
  created_at timestamptz not null default now(),
  unique (period_type, period_start, period_end, game_id, event_id, player_id)
);

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Persistent per-player/action windows used by trusted Edge Functions.
create table if not exists public.arcade_rate_limits (
  player_id uuid not null references public.profiles(user_id) on delete cascade,
  action text not null check (char_length(action) between 2 and 48),
  window_start timestamptz not null,
  hits integer not null default 0 check (hits >= 0),
  primary key (player_id, action, window_start)
);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'coin_transactions_reward_fk') then
    alter table public.coin_transactions add constraint coin_transactions_reward_fk
      foreign key (related_reward_id) references public.rewards(id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coin_transactions_event_fk') then
    alter table public.coin_transactions add constraint coin_transactions_event_fk
      foreign key (related_event_id) references public.arcade_events(id);
  end if;
end $$;

-- Indexes for player views, scoreboards, and administration.
create index if not exists profiles_status_idx on public.profiles(account_status);
create index if not exists game_sessions_player_recent_idx on public.game_sessions(player_id, started_at desc);
create index if not exists game_sessions_game_status_idx on public.game_sessions(game_id, status, started_at desc);
create index if not exists game_scores_game_rank_idx on public.game_scores(game_id, score desc, submitted_at asc) where status = 'validated';
create index if not exists game_scores_player_recent_idx on public.game_scores(player_id, submitted_at desc);
create index if not exists coin_transactions_player_recent_idx on public.coin_transactions(player_id, created_at desc);
create index if not exists player_achievements_player_idx on public.player_achievements(player_id, unlocked_at desc);
create index if not exists mission_progress_player_idx on public.mission_progress(player_id, period_key desc);
create index if not exists reward_redemptions_status_recent_idx on public.reward_redemptions(status, requested_at desc);
create index if not exists arcade_events_schedule_idx on public.arcade_events(status, starts_at, ends_at);
create index if not exists event_participants_rank_idx on public.event_participants(event_id, score desc, joined_at asc);
create index if not exists leaderboard_period_rank_idx on public.leaderboard_snapshots(period_type, period_start desc, rank asc);
create index if not exists admin_audit_recent_idx on public.admin_audit_logs(created_at desc);
create index if not exists arcade_rate_limits_window_idx on public.arcade_rate_limits(window_start);

-- Common timestamp helper.
create or replace function public.arcade_touch_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- User profile creation is tied to Supabase Auth; no client can choose role/status.
create or replace function public.arcade_create_profile()
returns trigger language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare
  base_name text;
begin
  -- Avoid an auth trigger failing on duplicate or untrusted signup metadata; players can edit later.
  base_name := 'player_' || left(replace(new.id::text, '-', ''), 12);
  insert into public.profiles(user_id, nickname)
  values (new.id, left(base_name, 24))
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists arcade_auth_user_created on auth.users;
create trigger arcade_auth_user_created after insert on auth.users
for each row execute function public.arcade_create_profile();

create or replace function public.arcade_block_sensitive_profile_edits()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user not in ('postgres', 'service_role') and
     (new.role is distinct from old.role or new.account_status is distinct from old.account_status or new.user_id is distinct from old.user_id) then
    raise exception 'Sensitive profile fields are managed by the server';
  end if;
  return new;
end;
$$;

drop trigger if exists arcade_profile_sensitive_guard on public.profiles;
create trigger arcade_profile_sensitive_guard before update on public.profiles
for each row execute function public.arcade_block_sensitive_profile_edits();

-- Ledger rows are append-only; refunds/adjustments must be compensating entries.
create or replace function public.arcade_reject_ledger_mutation()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Coin ledger entries are immutable';
end;
$$;
drop trigger if exists arcade_coin_immutable on public.coin_transactions;
create trigger arcade_coin_immutable before update or delete on public.coin_transactions
for each row execute function public.arcade_reject_ledger_mutation();

-- Restrict leaderboard profile data to nickname/avatar only.
create or replace function public.arcade_public_player_cards(p_player_ids uuid[])
returns table (player_id uuid, nickname text, avatar text)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.user_id, p.nickname, p.avatar
  from public.profiles p
  where p.user_id = any(p_player_ids) and p.account_status = 'active';
$$;

-- Server-only session creation; invoke only from a Supabase Edge Function.
create or replace function public.arcade_start_session(
  p_player_id uuid,
  p_game_id text,
  p_idempotency_key text,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_session_id uuid;
  v_existing public.game_sessions%rowtype;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 or char_length(p_idempotency_key) > 128 then
    raise exception 'Invalid idempotency key';
  end if;
  select * into v_existing from public.game_sessions where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.player_id <> p_player_id or v_existing.game_id <> p_game_id then raise exception 'Idempotency key conflict'; end if;
    return v_existing.id;
  end if;
  if not exists (select 1 from public.profiles where user_id = p_player_id and account_status = 'active') then
    raise exception 'Player is not eligible';
  end if;
  if not exists (
    select 1 from public.games g where g.id = p_game_id and g.is_enabled
      and (g.available_from is null or g.available_from <= now())
      and (g.available_until is null or g.available_until > now())
  ) then
    raise exception 'Game is unavailable';
  end if;
  insert into public.game_sessions(player_id, game_id, idempotency_key, client_metadata)
  values (p_player_id, p_game_id, p_idempotency_key, coalesce(p_metadata, '{}'::jsonb))
  returning id into v_session_id;
  return v_session_id;
end;
$$;

-- Basic server-side plausibility validation. Game-specific validators should be added in Edge Functions.
create or replace function public.arcade_submit_validated_score(
  p_player_id uuid,
  p_session_id uuid,
  p_score bigint,
  p_idempotency_key text,
  p_validation_notes jsonb default '{}'::jsonb
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_session public.game_sessions%rowtype;
  v_game public.games%rowtype;
  v_score_id uuid;
  v_coin_key text;
  v_validation_status public.arcade_score_status;
begin
  if p_score < 0 or p_idempotency_key is null or char_length(p_idempotency_key) < 8 or char_length(p_idempotency_key) > 128 then
    raise exception 'Invalid score submission';
  end if;

  select * into v_session from public.game_sessions where id = p_session_id for update;
  if not found or v_session.player_id <> p_player_id then raise exception 'Session not found'; end if;

  select * into v_game from public.games where id = v_session.game_id;
  if not found or not v_game.is_enabled then raise exception 'Game is unavailable'; end if;
  if v_session.status <> 'active' then
    select id into v_score_id from public.game_scores where session_id = p_session_id;
    if v_score_id is not null then return v_score_id; end if;
    raise exception 'Session is not active';
  end if;
  if p_score > v_game.max_score then raise exception 'Score exceeds configured maximum'; end if;
  if now() - v_session.started_at < make_interval(secs => v_game.min_session_seconds) then
    raise exception 'Session ended too quickly';
  end if;
  if now() - v_session.started_at > make_interval(secs => v_game.max_session_seconds) then
    raise exception 'Session expired';
  end if;

  v_validation_status := case
    when p_validation_notes ->> 'validator' = 'game-specific-v1' then 'validated'::public.arcade_score_status
    else 'flagged'::public.arcade_score_status
  end;

  insert into public.game_scores(session_id, player_id, game_id, score, status, validation_notes, idempotency_key)
  values (p_session_id, p_player_id, v_session.game_id, p_score, v_validation_status, coalesce(p_validation_notes, '{}'::jsonb), p_idempotency_key)
  returning id into v_score_id;

  update public.game_sessions set status = 'completed', completed_at = now() where id = p_session_id;

  if v_validation_status = 'validated' and v_game.completion_coin_reward > 0 then
    v_coin_key := 'game:' || p_idempotency_key;
    insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_game_id, description_th, idempotency_key)
    values (p_player_id, 'game_reward', v_game.completion_coin_reward, v_session.game_id, 'รางวัลจากการเล่นเกมที่ผ่านการตรวจสอบ', v_coin_key)
    on conflict (idempotency_key) do nothing;
  end if;
  return v_score_id;
end;
$$;

-- Atomic redemption: locks the player's wallet row and the reward inventory row.
-- Rejections/cancellations are not refunded automatically; use an audited compensating ledger entry.
create or replace function public.arcade_redeem_reward(p_player_id uuid, p_reward_id uuid, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_existing public.reward_redemptions%rowtype;
  v_reward public.rewards%rowtype;
  v_balance bigint;
  v_redemption_id uuid;
  v_reference text;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 or char_length(p_idempotency_key) > 128 then
    raise exception 'Invalid idempotency key';
  end if;

  select * into v_existing from public.reward_redemptions where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.player_id <> p_player_id or v_existing.reward_id <> p_reward_id then raise exception 'Idempotency key conflict'; end if;
    return v_existing.id;
  end if;

  perform 1 from public.profiles where user_id = p_player_id and account_status = 'active' for update;
  if not found then raise exception 'Player is not eligible'; end if;

  select * into v_reward from public.rewards where id = p_reward_id for update;
  if not found or not v_reward.is_enabled then raise exception 'Reward is unavailable'; end if;
  if (v_reward.available_from is not null and v_reward.available_from > now()) or
     (v_reward.available_until is not null and v_reward.available_until <= now()) then
    raise exception 'Reward is unavailable';
  end if;
  if v_reward.stock_remaining is not null and v_reward.stock_remaining <= 0 then raise exception 'Reward is out of stock'; end if;

  select coalesce(sum(delta_cc), 0) into v_balance from public.coin_transactions where player_id = p_player_id;
  if v_balance < v_reward.coin_price then raise exception 'Insufficient Christmas Coins'; end if;

  v_reference := upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));
  insert into public.reward_redemptions(reference_code, player_id, reward_id, coin_cost, idempotency_key)
  values (v_reference, p_player_id, p_reward_id, v_reward.coin_price, p_idempotency_key)
  returning id into v_redemption_id;

  if v_reward.stock_remaining is not null then
    update public.rewards set stock_remaining = stock_remaining - 1, updated_at = now() where id = p_reward_id;
  end if;

  if v_reward.coin_price > 0 then
    insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_reward_id, description_th, idempotency_key)
    values (p_player_id, 'reward_purchase', -v_reward.coin_price, p_reward_id, 'แลกรางวัล ' || v_reward.name_th, 'redeem:' || p_idempotency_key);
  end if;
  return v_redemption_id;
end;
$$;

-- Atomic persistent rate limiter for authenticated server actions.
create or replace function public.arcade_consume_rate_limit(
  p_player_id uuid,
  p_action text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_window_start timestamptz;
  v_hits integer;
begin
  if p_limit < 1 or p_window_seconds < 1 or char_length(p_action) not between 2 and 48 then
    raise exception 'Invalid rate limit parameters';
  end if;
  v_window_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.arcade_rate_limits(player_id, action, window_start, hits)
  values (p_player_id, p_action, v_window_start, 1)
  on conflict (player_id, action, window_start)
  do update set hits = public.arcade_rate_limits.hits + 1
  returning hits into v_hits;
  return v_hits <= p_limit;
end;
$$;

-- Enable RLS on all application tables.
alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.game_sessions enable row level security;
alter table public.game_scores enable row level security;
alter table public.coin_transactions enable row level security;
alter table public.achievements enable row level security;
alter table public.player_achievements enable row level security;
alter table public.missions enable row level security;
alter table public.mission_progress enable row level security;
alter table public.rewards enable row level security;
alter table public.reward_redemptions enable row level security;
alter table public.arcade_events enable row level security;
alter table public.event_participants enable row level security;
alter table public.leaderboard_snapshots enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.arcade_rate_limits enable row level security;

create or replace function public.arcade_is_admin()
returns boolean language sql stable security definer set search_path = public, auth, pg_temp as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and role = 'admin' and account_status = 'active');
$$;

-- A profile contains only public-facing identity fields plus protected role/status.
create policy profiles_select_self_or_admin on public.profiles for select to authenticated
  using (user_id = auth.uid() or public.arcade_is_admin());
create policy profiles_update_self on public.profiles for update to authenticated
  using (user_id = auth.uid() and account_status = 'active')
  with check (user_id = auth.uid() and account_status = 'active');

-- Public-safe player-card function for names/avatars on scoreboards.
revoke all on function public.arcade_public_player_cards(uuid[]) from public, anon;
grant execute on function public.arcade_public_player_cards(uuid[]) to authenticated;

-- Read policies. No direct client writes are granted for the competitive/economy tables.
create policy games_read_enabled on public.games for select to authenticated using (is_enabled);
create policy scores_read_validated_or_admin on public.game_scores for select to authenticated using (status = 'validated' or public.arcade_is_admin());
create policy achievements_read_enabled on public.achievements for select to authenticated using (is_enabled);
create policy player_achievements_read_own on public.player_achievements for select to authenticated using (player_id = auth.uid() or public.arcade_is_admin());
create policy missions_read_enabled on public.missions for select to authenticated using (is_enabled);
create policy mission_progress_read_own on public.mission_progress for select to authenticated using (player_id = auth.uid() or public.arcade_is_admin());
create policy rewards_read_enabled on public.rewards for select to authenticated using (is_enabled);
create policy redemptions_read_own on public.reward_redemptions for select to authenticated using (player_id = auth.uid() or public.arcade_is_admin());
create policy coin_transactions_read_own on public.coin_transactions for select to authenticated using (player_id = auth.uid() or public.arcade_is_admin());
create policy events_read_scheduled_active on public.arcade_events for select to authenticated using (status in ('scheduled', 'active', 'completed'));
create policy event_participants_read on public.event_participants for select to authenticated using (true);
create policy leaderboard_snapshots_read on public.leaderboard_snapshots for select to authenticated using (true);
create policy audit_read_admin on public.admin_audit_logs for select to authenticated using (public.arcade_is_admin());

-- Session metadata and player identifiers are not directly readable; trusted APIs return safe views.
create policy game_sessions_read_own on public.game_sessions for select to authenticated using (player_id = auth.uid() or public.arcade_is_admin());

-- Explicit grants: RLS is not a substitute for privileges. Sensitive writes remain service_role-only.
revoke all on public.profiles, public.games, public.game_sessions, public.game_scores,
  public.coin_transactions, public.achievements, public.player_achievements, public.missions,
  public.mission_progress, public.rewards, public.reward_redemptions, public.arcade_events,
  public.event_participants, public.leaderboard_snapshots, public.admin_audit_logs,
  public.arcade_rate_limits from anon, authenticated;
grant select on public.profiles, public.games, public.game_scores, public.achievements,
  public.player_achievements, public.missions, public.mission_progress, public.rewards,
  public.reward_redemptions, public.coin_transactions, public.arcade_events,
  public.event_participants, public.leaderboard_snapshots, public.game_sessions,
  public.admin_audit_logs to authenticated;
grant update (nickname, avatar) on public.profiles to authenticated;

revoke all on function public.arcade_start_session(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.arcade_submit_validated_score(uuid, uuid, bigint, text, jsonb) from public, anon, authenticated;
revoke all on function public.arcade_redeem_reward(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.arcade_consume_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.arcade_start_session(uuid, text, text, jsonb) to service_role;
grant execute on function public.arcade_submit_validated_score(uuid, uuid, bigint, text, jsonb) to service_role;
grant execute on function public.arcade_redeem_reward(uuid, uuid, text) to service_role;
grant execute on function public.arcade_consume_rate_limit(uuid, text, integer, integer) to service_role;
revoke all on function public.arcade_is_admin() from public, anon;
grant execute on function public.arcade_is_admin() to authenticated;

-- Apply timestamp updates to mutable profile, configuration, progress, and workflow rows.
drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at before update on public.profiles for each row execute function public.arcade_touch_updated_at();
drop trigger if exists games_touch_updated_at on public.games;
create trigger games_touch_updated_at before update on public.games for each row execute function public.arcade_touch_updated_at();
drop trigger if exists missions_touch_updated_at on public.missions;
create trigger missions_touch_updated_at before update on public.missions for each row execute function public.arcade_touch_updated_at();
drop trigger if exists mission_progress_touch_updated_at on public.mission_progress;
create trigger mission_progress_touch_updated_at before update on public.mission_progress for each row execute function public.arcade_touch_updated_at();
drop trigger if exists rewards_touch_updated_at on public.rewards;
create trigger rewards_touch_updated_at before update on public.rewards for each row execute function public.arcade_touch_updated_at();
drop trigger if exists redemptions_touch_updated_at on public.reward_redemptions;
create trigger redemptions_touch_updated_at before update on public.reward_redemptions for each row execute function public.arcade_touch_updated_at();
drop trigger if exists events_touch_updated_at on public.arcade_events;
create trigger events_touch_updated_at before update on public.arcade_events for each row execute function public.arcade_touch_updated_at();
drop trigger if exists event_participants_touch_updated_at on public.event_participants;
create trigger event_participants_touch_updated_at before update on public.event_participants for each row execute function public.arcade_touch_updated_at();

-- IMPORTANT: seed approved games/rewards/missions separately after review.
-- Never expose the service_role key to the browser. Use authenticated Supabase Edge Functions.
