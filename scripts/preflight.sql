-- ---------------------------------------------------------------------------------------------
-- Pre-launch check, read-only. Run in the Supabase SQL editor (or via any privileged session).
-- Returns one row per check: name, ok, detail. Nothing is written, nothing is seeded.
--
-- Companion to scripts/preflight.mjs (which covers the public surface: Worker URL, auth settings,
-- and — with a service-role key in the environment — the table reads).
-- ---------------------------------------------------------------------------------------------
with
games as (
  select id, is_enabled, max_score,
         (scoring_rules->'server_validation'->>'max_points_per_second')::numeric as rate,
         available_from, available_until
    from public.games
),
rewards as (
  select id, name_th, coin_price, is_enabled, stock_remaining, available_from, available_until from public.rewards
),
board as (
  select period_type, period_start, game_id, player_id, rank from public.leaderboard_snapshots
),
ledger as (
  select player_id, delta_cc, idempotency_key from public.coin_transactions
),
checks as (
  select 'games: 8 enabled with a per-game ceiling and rate guard' as name,
         (select count(*) from games where is_enabled) = 8
           and (select bool_and(max_score > 0 and rate > 0) from games where is_enabled) as ok,
         (select count(*) || ' enabled; ' || coalesce(min(max_score)::text, '-') || '..' || coalesce(max(max_score)::text, '-') || ' max' from games where is_enabled) as detail

  union all
  select 'games: no window closed in the past',
         (select count(*) from games where is_enabled and available_until is not null and available_until < now()) = 0,
         coalesce((select string_agg(id, ', ') from games where is_enabled and available_until is not null and available_until < now()), 'all open')

  union all
  select 'rewards: catalogue is open and priced',
         (select count(*) from rewards where is_enabled) > 0
           and (select bool_and(coin_price > 0 and coalesce(stock_remaining, 0) >= 0) from rewards where is_enabled),
         (select count(*) || ' enabled; ' || coalesce(min(coin_price)::text, '-') || '..' || coalesce(max(coin_price)::text, '-') || ' CC' from rewards where is_enabled)

  union all
  select 'board: exactly one overall set',
         (select count(distinct player_id) from board where period_type = 'overall' and period_start is null and game_id is null)
           = (select count(*) from board where period_type = 'overall' and period_start is null and game_id is null),
         (select count(*)::text from board where period_type = 'overall' and period_start is null and game_id is null) || ' overall rows'

  union all
  select 'board: no duplicate rank within a set',
         (select count(*) from (
            select period_type, coalesce(game_id, '-') as g, coalesce(period_start::text, '-') as p, rank, count(*)
              from board group by 1,2,3,4 having count(*) > 1) d) = 0,
         (select count(*)::text from board) || ' snapshot rows total'

  union all
  select 'board: every rank is >= 1',
         (select count(*) from board where rank < 1) = 0,
         'min rank ' || coalesce((select min(rank)::text from board), '-')

  union all
  select 'board: newest daily row is from today or yesterday (job alive)',
         coalesce((select max(period_start) from board where period_type = 'daily') >= date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok' - interval '1 day', true),
         coalesce((select max(period_start)::text from board where period_type = 'daily'), 'no daily rows yet')

  union all
  select 'ledger: no duplicated idempotency key',
         (select count(*) from (select idempotency_key from ledger where idempotency_key is not null group by 1 having count(*) > 1) d) = 0,
         (select count(*)::text from ledger) || ' ledger rows'

  union all
  select 'ledger: no player in the negative',
         (select count(*) from (select player_id from ledger group by 1 having sum(delta_cc) < 0) n) = 0,
         coalesce((select string_agg(left(player_id::text, 8) || '=' || total::text, ', ') from (select player_id, sum(delta_cc) as total from ledger group by 1 having sum(delta_cc) < 0) n), 'ok')

  union all
  select 'ledger: written only by the server (immutability trigger present)',
         exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                  where t.tgname = 'arcade_coin_immutable' and c.relname = 'coin_transactions' and t.tgenabled <> 'D'),
         (select coalesce(bool_or(tgenabled <> 'D')::text, 'missing') from pg_trigger where tgname = 'arcade_coin_immutable')

  union all
  select 'score pipeline: board refresh wired into submission',
         position('arcade_refresh_player_board' in pg_get_functiondef('public.arcade_submit_validated_score(uuid,uuid,bigint,text,jsonb)'::regprocedure)) > 0,
         case when position('arcade_refresh_player_board' in pg_get_functiondef('public.arcade_submit_validated_score(uuid,uuid,bigint,text,jsonb)'::regprocedure)) > 0
              then 'live board refresh present' else 'migration 20261210140000 not applied yet' end

  union all
  select 'score pipeline: achievement hook present',
         exists (select 1 from pg_trigger where tgname = 'arcade_score_progress' and tgenabled <> 'D'),
         'trigger arcade_score_progress'

  union all
  select 'cron: the three maintenance jobs are active',
         (select count(*) from cron.job where jobname in ('arcade_refresh_leaderboard','arcade_expire_sessions','arcade_expire_redemptions') and active) = 3,
         coalesce((select string_agg(jobname || '@' || schedule, ', ') from cron.job where active), 'none')

  union all
  select 'cron: latest runs succeeded',
         (select count(*) from cron.job_run_details where status <> 'succeeded' and start_time > now() - interval '2 days') = 0,
         coalesce((select string_agg(distinct status, ',') from cron.job_run_details where start_time > now() - interval '2 days'), 'no runs recorded')

  union all
  select 'events: empty table or at least one live event',
         (select count(*) from public.arcade_events) = 0
           or exists (select 1 from public.arcade_events where ends_at is null or ends_at > now()),
         (select count(*)::text || ' event rows' from public.arcade_events)

  union all
  select 'players: at least one non-admin account has played',
         exists (select 1 from public.profiles p join public.game_sessions s on s.player_id = p.user_id where p.role <> 'admin'),
         (select count(*)::text || ' profiles; ' || (select count(*)::text from public.game_sessions) || ' sessions' from public.profiles)
)
select name, ok,
       case when ok then 'PASS' else 'FAIL' end as result,
       detail
  from checks
 order by ok asc, name;
