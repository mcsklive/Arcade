-- ---------------------------------------------------------------------------------------------
-- Leaderboard freshness (2026-12-10)
--
-- Problem: snapshots were only written by the 03:10 pg_cron job, so a score submitted at 10:00
-- did not appear on the "today" / "this week" / "overall" board until the next morning. For an
-- event-day arcade that is the wrong behaviour — players check the board right after a round.
--
-- Fix, in two halves:
--   1. `arcade_refresh_player_board(p_player_id)` rewrites ONLY the boards that this player can
--      affect: their overall / today / this-week row (when they are inside the top 100) and their
--      per-game best row for every game they have played. It also fixes the rank of everyone the
--      player displaced, because each row is recomputed from the same window function. Rows of
--      players who fell out of the top 100 are removed.
--   2. `arcade_submit_validated_score` calls it at the end of the same statement, so the board a
--      player opens right after a round is already current. Nothing else in that function changes:
--      validation, the score row, the completion coin (idempotency key `game:<key>`) and the
--      "return the existing score id on retry" behaviour stay exactly as they are.
--
-- The nightly `arcade_refresh_leaderboard_snapshots(p_limit)` job stays as the sweep that also
-- covers players who never submit again and trims the board.
-- ---------------------------------------------------------------------------------------------

create or replace function public.arcade_refresh_player_board(p_player_id uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_today timestamptz;
  v_week_start timestamptz;
  v_rank integer;
  v_best record;
  v_touched integer := 0;
begin
  if p_player_id is null then return 0; end if;

  v_today := date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok';
  v_week_start := (date_trunc('day', now() at time zone 'Asia/Bangkok')
                   - make_interval(days => extract(isodow from (now() at time zone 'Asia/Bangkok'))::int - 1))
                  at time zone 'Asia/Bangkok';

  -- The three global boards are rebuilt whole: they are capped at 100 rows each and a full rebuild
  -- is the only way to be sure the players this one displaced also get a corrected rank.
  -- overall ------------------------------------------------------------------------------------
  delete from public.leaderboard_snapshots
   where period_type = 'overall' and period_start is null and game_id is null and event_id is null;
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'overall', null, null, null, player_id, rank, total from (
    select player_id, sum(score) as total,
           row_number() over (order by sum(score) desc, player_id) as rank
      from public.game_scores where status = 'validated' group by player_id
  ) r where rank <= 100;

  -- today --------------------------------------------------------------------------------------
  delete from public.leaderboard_snapshots
   where period_type = 'daily' and period_start = v_today and game_id is null and event_id is null;
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'daily', v_today, v_today + interval '1 day', null, player_id, rank, total from (
    select player_id, sum(score) as total,
           row_number() over (order by sum(score) desc, player_id) as rank
      from public.game_scores where status = 'validated' and submitted_at >= v_today
     group by player_id
  ) r where rank <= 100;

  -- this week ----------------------------------------------------------------------------------
  delete from public.leaderboard_snapshots
   where period_type = 'weekly' and period_start = v_week_start and game_id is null and event_id is null;
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'weekly', v_week_start, v_week_start + interval '7 days', null, player_id, rank, total from (
    select player_id, sum(score) as total,
           row_number() over (order by sum(score) desc, player_id) as rank
      from public.game_scores where status = 'validated' and submitted_at >= v_week_start
     group by player_id
  ) r where rank <= 100;

  -- per-game best (only the games this player has actually played) --------------------------------
  for v_best in
    select game_id from public.game_scores
     where status = 'validated' and player_id = p_player_id group by game_id
  loop
    delete from public.leaderboard_snapshots
     where period_type = 'single_game' and period_start is null and event_id is null
       and game_id = v_best.game_id;
    insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
    select 'single_game', null, null, game_id, player_id, rank, best from (
      select game_id, player_id, max(score) as best,
             row_number() over (partition by game_id order by max(score) desc, player_id) as rank
        from public.game_scores where status = 'validated' and game_id = v_best.game_id
       group by game_id, player_id
    ) g where rank <= 100;
    v_touched := v_touched + 1;
  end loop;

  select rank into v_rank from public.leaderboard_snapshots
   where period_type = 'overall' and period_start is null and player_id = p_player_id;
  return coalesce(v_rank, 0);
end;
$$;

revoke all on function public.arcade_refresh_player_board(uuid) from public, anon, authenticated;
grant execute on function public.arcade_refresh_player_board(uuid) to service_role;

-- Re-point score submission at the incremental refresh; identical to the previous body except for
-- the `perform public.arcade_refresh_player_board(...)` before returning.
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

  if v_validation_status = 'validated' then
    perform public.arcade_refresh_player_board(p_player_id);
  end if;

  return v_score_id;
end;
$$;

revoke all on function public.arcade_submit_validated_score(uuid, uuid, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.arcade_submit_validated_score(uuid, uuid, bigint, text, jsonb) to service_role;
