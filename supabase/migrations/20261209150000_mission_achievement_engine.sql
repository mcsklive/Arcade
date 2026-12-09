-- ---------------------------------------------------------------------------------------------
-- Mission + achievement engine (2026-12-09)
-- All progress is derived from validated play on the server. Nothing here trusts the browser:
-- the client only reads mission_progress / player_achievements, and rewards are minted by this
-- function alone with idempotent ledger keys.
--   mission:<mission_id>:<period_key>    mission reward, once per Bangkok day
--   achievement:<achievement_id>         achievement reward, once ever per player
-- ---------------------------------------------------------------------------------------------

-- A validated memory-match run counts as "perfect" when the player's best score on that game is
-- at least 90% of the configured maximum. Threshold lives in the requirement jsonb so the office
-- can tune it without a migration.
create or replace function public.arcade_metric_value(
  p_player_id uuid,
  p_metric text,
  p_req jsonb default '{}'::jsonb
) returns numeric language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_value numeric;
begin
  case p_metric
    when 'games_completed' then
      select count(*) into v_value from public.game_scores
       where player_id = p_player_id and status = 'validated';
    when 'distinct_games_completed' then
      select count(distinct game_id) into v_value from public.game_scores
       where player_id = p_player_id and status = 'validated';
    when 'gifts_collected' then
      -- Gift Catcher is the only gift-collecting game; taps are its unit of score.
      select coalesce(sum(score), 0) into v_value from public.game_scores
       where player_id = p_player_id and status = 'validated' and game_id = 'gift-catcher';
    when 'quiz_correct' then
      select count(*) into v_value from public.game_scores
       where player_id = p_player_id and status = 'validated' and game_id = 'xmas-quiz';
    when 'verified_reward' then
      -- "ได้รับรางวัลที่ตรวจสอบแล้ว" = a coin reward was actually minted from a validated score.
      -- Never count score > 0: that paid the badge for a 0-point run during testing.
      select count(*) into v_value from public.coin_transactions
       where player_id = p_player_id and transaction_type = 'game_reward' and delta_cc > 0;
    when 'leaderboard_entry' then
      select count(*) into v_value from public.leaderboard_snapshots
       where player_id = p_player_id and period_type = 'overall';
    when 'memory_match_condition' then
      select count(*) into v_value from public.game_scores s
        join public.games g on g.id = s.game_id
       where s.player_id = p_player_id and s.status = 'validated' and s.game_id = 'memory-match'
         and s.score >= g.max_score * coalesce((p_req ->> 'ratio')::numeric, 0.9);
    else
      v_value := 0;
  end case;
  return coalesce(v_value, 0);
end;
$$;

create or replace function public.arcade_mission_metric(
  p_mission_type text,
  p_req jsonb default '{}'::jsonb
) returns text language sql immutable as $$
  select case p_mission_type
    when 'play_any_game'        then 'games_completed'
    when 'play_multiple_games'  then 'games_completed'
    when 'finish_specific_game' then 'games_completed'
    when 'play_distinct_games'  then 'distinct_games_completed'
    when 'collect_gifts'        then 'gifts_collected'
    when 'answer_quiz'          then 'quiz_correct'
    else coalesce(p_req ->> 'metric', 'games_completed')
  end;
$$;

create or replace function public.arcade_mission_requirement(
  p_mission_type text,
  p_req jsonb default '{}'::jsonb
) returns numeric language sql immutable as $$
  select greatest(coalesce((p_req ->> 'games_completed')::numeric,
                           (p_req ->> 'gte')::numeric, 1), 0.01);
$$;

-- Single scoring entry point. p_run_id uniqueness across rewards keeps a retry from paying twice.
create or replace function public.arcade_award_missions_and_achievements(
  p_player_id uuid,
  p_cause text,
  p_run_id text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_period date := (now() at time zone 'Asia/Bangkok')::date;
  v_mission record;
  v_ach record;
  v_value numeric;
  v_target numeric;
  v_unlocked integer := 0;
  v_missions_done integer := 0;
  v_cc integer := 0;
  v_progress numeric;
begin
  if p_player_id is null then raise exception 'Player is required'; end if;
  if p_run_id is null or length(p_run_id) < 8 or length(p_run_id) > 120 then
    raise exception 'Invalid run id';
  end if;

  -- 1) Achievements: progress is stored as the raw metric, unlocking is one-way.
  for v_ach in
    select id, requirement, reward_cc, icon
      from public.achievements
     where is_enabled
     order by id
  loop
    v_value := public.arcade_metric_value(p_player_id, v_ach.requirement ->> 'type', v_ach.requirement);
    v_target := greatest(coalesce((v_ach.requirement ->> 'gte')::numeric, 1), 0.01);

    insert into public.player_achievements(player_id, achievement_id, progress, unlocked_at)
    values (p_player_id, v_ach.id, least(v_value, v_target),
            case when v_value >= v_target then now() else null end)
    on conflict (player_id, achievement_id) do update
       set progress = greatest(public.player_achievements.progress, least(v_value, v_target)),
           unlocked_at = coalesce(public.player_achievements.unlocked_at,
                                  case when v_value >= v_target then now() else null end);

    if v_value >= v_target and v_ach.reward_cc > 0 then
      -- Only pay when this call actually flipped the row from locked to unlocked.
      if exists (select 1 from public.player_achievements
                  where player_id = p_player_id and achievement_id = v_ach.id
                    and unlocked_at is not null) then
        insert into public.coin_transactions(player_id, transaction_type, delta_cc, description_th, idempotency_key)
        values (p_player_id, 'achievement_reward', v_ach.reward_cc,
                'รางวัลความสำเร็จ · ' || (select title_th from public.achievements where id = v_ach.id),
                'achievement:' || v_ach.id)
        on conflict (idempotency_key) do nothing;
        if found then
          v_unlocked := v_unlocked + 1;
          v_cc := v_cc + v_ach.reward_cc;
        end if;
      end if;
    end if;
  end loop;

  -- 2) Missions: daily missions reset by Bangkok date; progress never rewinds.
  for v_mission in
    select id, title_th, mission_type, requirement, reward_cc, is_daily, starts_at, ends_at
      from public.missions
     where is_enabled
       and (starts_at is null or starts_at <= now())
       and (ends_at is null or ends_at > now())
     order by created_at
  loop
    v_value := public.arcade_metric_value(p_player_id, public.arcade_mission_metric(v_mission.mission_type, v_mission.requirement), v_mission.requirement);
    v_target := public.arcade_mission_requirement(v_mission.mission_type, v_mission.requirement);

    -- finish_specific_game only counts runs of the named game.
    if v_mission.mission_type = 'finish_specific_game' and v_mission.requirement ? 'game_id' then
      select count(*) into v_value from public.game_scores
       where player_id = p_player_id and status = 'validated'
         and game_id = v_mission.requirement ->> 'game_id'
         and (now() at time zone 'Asia/Bangkok')::date = v_period;
    end if;

    v_progress := least(v_value, v_target);

    insert into public.mission_progress(player_id, mission_id, period_key, progress, completed_at, updated_at)
    values (p_player_id, v_mission.id, v_period, v_progress,
            case when v_value >= v_target then now() else null end, now())
    on conflict (player_id, mission_id, period_key) do update
       set progress = greatest(public.mission_progress.progress, excluded.progress),
           completed_at = coalesce(public.mission_progress.completed_at, excluded.completed_at),
           updated_at = now();

    if v_value >= v_target and v_mission.reward_cc > 0 then
      insert into public.coin_transactions(player_id, transaction_type, delta_cc, description_th, idempotency_key)
      values (p_player_id, 'mission_reward', v_mission.reward_cc,
              'รางวัลภารกิจ · ' || v_mission.title_th,
              'mission:' || v_mission.id::text || ':' || v_period::text)
      on conflict (idempotency_key) do nothing;
      if found then
        update public.mission_progress
           set reward_claimed_at = now(), updated_at = now()
         where player_id = p_player_id and mission_id = v_mission.id and period_key = v_period
           and reward_claimed_at is null;
        v_missions_done := v_missions_done + 1;
        v_cc := v_cc + v_mission.reward_cc;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'period', v_period,
    'achievements_unlocked', v_unlocked,
    'missions_completed', v_missions_done,
    'cc_awarded', v_cc,
    'run_id', p_run_id
  );
end;
$$;

revoke all on function public.arcade_metric_value(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.arcade_award_missions_and_achievements(uuid, text, text) from public, anon, authenticated;
grant execute on function public.arcade_award_missions_and_achievements(uuid, text, text) to service_role;
grant execute on function public.arcade_metric_value(uuid, text, jsonb) to service_role;

-- Hook: every validated submission re-evaluates this player's missions and achievements.
create or replace function public.arcade_on_score_validated()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'validated' then
    perform public.arcade_award_missions_and_achievements(new.player_id, 'score', 'score:' || new.id::text);
  end if;
  return new;
end;
$$;

drop trigger if exists arcade_score_progress on public.game_scores;
create trigger arcade_score_progress
  after insert on public.game_scores
  for each row execute function public.arcade_on_score_validated();

-- Snapshot refresh may unlock "leaderboard_entry", so evaluate again after the board is written.
create or replace function public.arcade_refresh_leaderboard_snapshots(p_limit integer default 100)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_today timestamptz;
  v_week_start timestamptz;
  v_written integer := 0;
  v_rows integer;
  v_player record;
begin
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'Invalid snapshot limit';
  end if;

  v_today := date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok';
  v_week_start := (date_trunc('day', now() at time zone 'Asia/Bangkok')
                   - make_interval(days => extract(isodow from (now() at time zone 'Asia/Bangkok'))::int - 1))
                  at time zone 'Asia/Bangkok';

  delete from public.leaderboard_snapshots
   where period_type = 'overall' and period_start is null and game_id is null and event_id is null;
  with ranked as (
    select player_id, sum(score) as total from public.game_scores
     where status = 'validated' group by player_id order by total desc, player_id limit p_limit
  ), numbered as (
    select player_id, total, row_number() over (order by total desc, player_id) as rank from ranked
  )
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'overall', null, null, null, player_id, rank, total from numbered;

  delete from public.leaderboard_snapshots
   where period_type = 'daily' and period_start = v_today and game_id is null and event_id is null;
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'daily', v_today, v_today + interval '1 day', null, player_id, rank, total from (
    select player_id, sum(score) as total,
           row_number() over (order by sum(score) desc, player_id) as rank
      from public.game_scores
     where status = 'validated' and submitted_at >= v_today
     group by player_id order by total desc, player_id limit p_limit
  ) d;

  delete from public.leaderboard_snapshots
   where period_type = 'weekly' and period_start = v_week_start and game_id is null and event_id is null;
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'weekly', v_week_start, v_week_start + interval '7 days', null, player_id, rank, total from (
    select player_id, sum(score) as total,
           row_number() over (order by sum(score) desc, player_id) as rank
      from public.game_scores
     where status = 'validated' and submitted_at >= v_week_start
     group by player_id order by total desc, player_id limit p_limit
  ) w;

  delete from public.leaderboard_snapshots
   where period_type = 'single_game' and period_start is null and event_id is null;
  insert into public.leaderboard_snapshots(period_type, period_start, period_end, game_id, player_id, rank, score)
  select 'single_game', null, null, game_id, player_id, rank, best from (
    select game_id, player_id, best,
           row_number() over (partition by game_id order by best desc, player_id) as rank
      from (select game_id, player_id, max(score) as best from public.game_scores
             where status = 'validated' group by game_id, player_id) b
  ) sg where rank <= p_limit;

  -- "leaderboard_entry" depends on the board we just wrote: re-evaluate achievements so a player
  -- who only now appears earns the badge (mission rewards stay idempotent by period key).
  for v_player in select distinct player_id from public.leaderboard_snapshots where period_type = 'overall' loop
    perform public.arcade_award_missions_and_achievements(v_player.player_id, 'leaderboard',
              'lb:' || v_today::text || ':' || v_player.player_id::text);
  end loop;

  select count(*) into v_rows from public.leaderboard_snapshots;
  v_written := v_rows;
  return v_written;
end;
$$;

revoke all on function public.arcade_refresh_leaderboard_snapshots(integer) from public, anon, authenticated;
grant execute on function public.arcade_refresh_leaderboard_snapshots(integer) to service_role;
