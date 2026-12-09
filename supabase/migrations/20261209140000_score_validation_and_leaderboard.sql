-- Phase 5 completion: per-game score validation, leaderboard snapshot writer, and the session sweeper schedule.
--
-- Design notes
-- * Validation rules live in `games.scoring_rules` (already part of the schema), so adding a game
--   never requires a new migration. A game is only trusted when it declares a *server* rule:
--     { "server_validation": { "scheme": "range" | "match_total", "min": 0, "max": 500,
--                              "duration_tolerance_seconds": 60, "max_points_per_second": 40 } }
--   Anything else (missing, unknown scheme, or only a client-declared rule) keeps the score
--   `flagged` (pending review) and awards no coins, exactly as before.
-- * `arcade_submit_validated_score` is redefined so the *database* decides the status. The Edge
--   Function can no longer promote a score by sending a magic string, and coin credits stay tied
--   to a `validated` status with a positive `completion_coin_reward`.
-- * The snapshot writer materialises the four leaderboard periods the UI reads
--   (`overall`, `daily`, `weekly`, `single_game`) from `validated` scores only.

-- ---------------------------------------------------------------------------------------------
-- 1) Server-side score validation
-- ---------------------------------------------------------------------------------------------
create or replace function public.arcade_evaluate_score(
  p_game public.games,
  p_score bigint,
  p_session_seconds numeric
)
returns jsonb language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_rule jsonb;
  v_scheme text;
  v_min bigint;
  v_max bigint;
  v_tolerance integer;
  v_rate numeric;
begin
  v_rule := p_game.scoring_rules -> 'server_validation';
  if v_rule is null or jsonb_typeof(v_rule) <> 'object' then
    return jsonb_build_object('status', 'flagged', 'reason', 'no-server-validator');
  end if;

  v_scheme := v_rule ->> 'scheme';
  v_min := coalesce((v_rule ->> 'min')::bigint, 0);
  v_max := coalesce((v_rule ->> 'max')::bigint, p_game.max_score);
  v_tolerance := coalesce((v_rule ->> 'duration_tolerance_seconds')::integer, 60);
  v_rate := (v_rule ->> 'max_points_per_second')::numeric;

  if v_scheme = 'range' or v_scheme = 'match_total' then
    if p_score < v_min then
      return jsonb_build_object('status', 'rejected', 'reason', 'below-minimum');
    end if;
    if p_score > v_max then
      return jsonb_build_object('status', 'rejected', 'reason', 'above-maximum');
    end if;
    if v_scheme = 'match_total' then
      -- Games whose score equals a total they report (e.g. matched pairs) must match exactly.
      if (v_rule ->> 'expected_total') is not null and p_score <> (v_rule ->> 'expected_total')::bigint then
        return jsonb_build_object('status', 'rejected', 'reason', 'total-mismatch');
      end if;
    end if;
    if v_rate is not null and v_rate > 0 then
      if p_score > ceil((p_session_seconds + v_tolerance) * v_rate) then
        return jsonb_build_object('status', 'rejected', 'reason', 'implausible-rate');
      end if;
    end if;
    return jsonb_build_object('status', 'validated', 'reason', 'range-ok', 'scheme', v_scheme);
  end if;

  return jsonb_build_object('status', 'flagged', 'reason', 'unknown-scheme');
end;
$$;

revoke all on function public.arcade_evaluate_score(public.games, bigint, numeric) from public, anon, authenticated;
grant execute on function public.arcade_evaluate_score(public.games, bigint, numeric) to service_role;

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
  v_verdict jsonb;
  v_validation_status public.arcade_score_status;
  v_seconds numeric;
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

  v_seconds := extract(epoch from (now() - v_session.started_at));
  v_verdict := public.arcade_evaluate_score(v_game, p_score, v_seconds);
  v_validation_status := (v_verdict ->> 'status')::public.arcade_score_status;

  insert into public.game_scores(session_id, player_id, game_id, score, status, validation_notes, idempotency_key)
  values (
    p_session_id, p_player_id, v_session.game_id, p_score, v_validation_status,
    coalesce(p_validation_notes, '{}'::jsonb) || jsonb_build_object('verdict', v_verdict, 'session_seconds', round(v_seconds, 2)),
    p_idempotency_key
  )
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

revoke all on function public.arcade_submit_validated_score(uuid, uuid, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.arcade_submit_validated_score(uuid, uuid, bigint, text, jsonb) to service_role;

-- Enable a conservative server rule for the launch catalogue. The ranges come from each game's
-- `max_score`; coins stay at 0 until the office decides real payouts.
update public.games
   set scoring_rules = jsonb_set(
         coalesce(scoring_rules, '{}'::jsonb),
         '{server_validation}',
         jsonb_build_object(
           'scheme', 'range',
           'min', 0,
           'max', max_score,
           'duration_tolerance_seconds', 15,
           -- Ceiling on how fast a legitimate score can grow. Calibrated so the shortest
           -- sessions (lucky-wheel, 120 s) still fit their whole range: 100000 / 135 ≈ 741/s.
           -- Tune per game by editing scoring_rules.server_validation.
           'max_points_per_second', 800
         ),
         true
       ),
       updated_at = now()
 where is_enabled
   and not (coalesce(scoring_rules, '{}'::jsonb) ? 'server_validation');

-- ---------------------------------------------------------------------------------------------
-- 2) Leaderboard snapshot writer
-- ---------------------------------------------------------------------------------------------
-- Periods are computed in Asia/Bangkok so "today" matches what players see.
--   overall     : period_start = NULL (one rolling set, mirroring the UI query)
--   daily       : period_start = current Bangkok date at 00:00
--   weekly      : period_start = Monday 00:00 Bangkok of the current week
--   single_game : one row per game_id, same rolling window as overall
-- Each run deletes the previous rows for the window it is about to write, so ranks never go stale.
create or replace function public.arcade_refresh_leaderboard_snapshots(p_limit integer default 100)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_today timestamptz;
  v_week_start timestamptz;
  v_written integer := 0;
  v_rows integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'Invalid snapshot limit';
  end if;

  v_today := date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok';
  v_week_start := (date_trunc('day', now() at time zone 'Asia/Bangkok')
                   - make_interval(days => extract(isodow from (now() at time zone 'Asia/Bangkok'))::int - 1))
                  at time zone 'Asia/Bangkok';

  -- overall
  delete from public.leaderboard_snapshots
   where period_type = 'overall' and period_start is null and game_id is null and event_id is null;
  with ranked as (
    select player_id, sum(score) as total
      from public.game_scores
     where status = 'validated'
     group by player_id
     order by total desc, player_id
     limit p_limit
  ), numbered as (
    select player_id, total, row_number() over (order by total desc, player_id) as rank from ranked
  )
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'overall', null, null, null, player_id, rank, total from numbered;
  get diagnostics v_rows = row_count; v_written := v_written + v_rows;

  -- daily
  delete from public.leaderboard_snapshots
   where period_type = 'daily' and period_start = v_today and game_id is null;
  with ranked as (
    select player_id, sum(score) as total
      from public.game_scores
     where status = 'validated' and submitted_at >= v_today
     group by player_id
     order by total desc, player_id
     limit p_limit
  ), numbered as (
    select player_id, total, row_number() over (order by total desc, player_id) as rank from ranked
  )
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'daily', v_today, v_today + interval '1 day', null, player_id, rank, total from numbered;
  get diagnostics v_rows = row_count; v_written := v_written + v_rows;

  -- weekly
  delete from public.leaderboard_snapshots
   where period_type = 'weekly' and period_start = v_week_start and game_id is null;
  with ranked as (
    select player_id, sum(score) as total
      from public.game_scores
     where status = 'validated' and submitted_at >= v_week_start
     group by player_id
     order by total desc, player_id
     limit p_limit
  ), numbered as (
    select player_id, total, row_number() over (order by total desc, player_id) as rank from ranked
  )
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'weekly', v_week_start, v_week_start + interval '7 days', null, player_id, rank, total from numbered;
  get diagnostics v_rows = row_count; v_written := v_written + v_rows;

  -- single_game (best score per player per game, rolling window like overall)
  delete from public.leaderboard_snapshots where period_type = 'single_game' and period_start is null;
  with best as (
    select game_id, player_id, max(score) as best_score
      from public.game_scores
     where status = 'validated'
     group by game_id, player_id
  ), ranked as (
    select game_id, player_id, best_score,
           row_number() over (partition by game_id order by best_score desc, player_id) as rank
      from best
  )
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'single_game', null, null, game_id, player_id, rank, best_score
    from ranked where rank <= p_limit;
  get diagnostics v_rows = row_count; v_written := v_written + v_rows;

  return v_written;
end;
$$;

revoke all on function public.arcade_refresh_leaderboard_snapshots(integer) from public, anon, authenticated;
grant execute on function public.arcade_refresh_leaderboard_snapshots(integer) to service_role;

-- The UI reads snapshots as an authenticated player; the existing `leaderboard_snapshots_read`
-- policy already allows that and writes stay service_role-only, so no policy change is needed.

-- ---------------------------------------------------------------------------------------------
-- 3) Schedule both maintenance jobs (pg_cron)
-- ---------------------------------------------------------------------------------------------
-- Both times are UTC: 10:10 ICT (leaderboard) and 10:20 ICT (session sweeper).
-- These were applied as separate statements after the migration above; keeping them here documents
-- the exact live configuration. `arcade-origin-probe` style probes are not part of the schedule.
create extension if not exists pg_cron;

select cron.unschedule('arcade_refresh_leaderboard') where exists (select 1 from cron.job where jobname = 'arcade_refresh_leaderboard');
select cron.schedule('arcade_refresh_leaderboard', '10 3 * * *', $$select public.arcade_refresh_leaderboard_snapshots(100);$$);

select cron.unschedule('arcade_expire_sessions') where exists (select 1 from cron.job where jobname = 'arcade_expire_sessions');
select cron.schedule('arcade_expire_sessions', '20 3 * * *', $$select public.arcade_expire_stale_sessions(3600);$$);
