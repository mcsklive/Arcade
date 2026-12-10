-- ---------------------------------------------------------------------------------------------
-- Post-event analytics, read-only. Run in the Supabase SQL editor.
--
-- There is no client-side telemetry in the arcade, and none is needed: every round already writes
-- a `game_sessions` row and every accepted round writes a `game_scores` row, and every coin and
-- redemption is in an immutable ledger. These queries turn that into the post-event report.
--
-- All dates are Asia/Bangkok (the event's local day), matching the leaderboard period logic.
-- ---------------------------------------------------------------------------------------------

-- 1. Games: how many rounds were started / finished / rejected, and by how many distinct players.
select s.game_id,
       count(*)                                                        as rounds_started,
       count(*) filter (where s.status = 'completed')                   as rounds_completed,
       count(*) filter (where s.status = 'expired')                     as rounds_abandoned,
       count(distinct s.player_id)                                      as players,
       round(100.0 * count(*) filter (where s.status = 'completed') / nullif(count(*), 0), 1) as completion_pct
  from public.game_sessions s
 group by s.game_id
 order by rounds_started desc;

-- 2. Scores: accepted vs rejected, and the spread of scores per game.
select game_id,
       count(*)                                      as submissions,
       count(*) filter (where status = 'validated')   as validated,
       count(*) filter (where status <> 'validated')  as rejected,
       max(score) filter (where status = 'validated') as best_score,
       round(avg(score) filter (where status = 'validated'), 1) as avg_score
  from public.game_scores
 group by game_id
 order by validated desc;

-- 3. Daily activity (rounds and unique players per Bangkok day).
select (s.started_at at time zone 'Asia/Bangkok')::date as day,
       count(*)                             as rounds,
       count(distinct s.player_id)          as players,
       count(distinct s.game_id)            as games_touched
  from public.game_sessions s
 group by 1
 order by 1;

-- 4. Hourly heat map for event day operations (which hours need more tables/space).
select to_char(s.started_at at time zone 'Asia/Bangkok', 'HH24:00') as hour_slot,
       count(*) as rounds,
       count(distinct s.player_id) as players
  from public.game_sessions s
 group by 1
 order by 1;

-- 5. Coin economy: how many CC were minted, by source, and what is still unspent.
select transaction_type,
       count(*)        as entries,
       sum(delta_cc)   as total_cc
  from public.coin_transactions
 group by transaction_type
 order by total_cc desc;

select (select coalesce(sum(delta_cc), 0) from public.coin_transactions) as minted_minus_spent_cc,
       (select coalesce(sum(delta_cc), 0) from public.coin_transactions where delta_cc > 0) as minted_cc,
       (select abs(coalesce(sum(delta_cc), 0)) from public.coin_transactions where delta_cc < 0) as spent_cc;

-- 6. Redemptions: what was handed out, and what is still sitting in bags (hand-over list).
select r.name_th,
       count(*)                                        as redemptions,
       count(*) filter (where rr.status = 'approved')  as in_bag,
       count(*) filter (where rr.status = 'rejected')  as refunded,
       sum(rr.coin_cost) filter (where rr.status = 'approved') as cc_spent
  from public.reward_redemptions rr
  join public.rewards r on r.id = rr.reward_id
 group by r.name_th
 order by redemptions desc;

-- 7. Players at a glance (nickname is public data; email is never selected).
select p.nickname,
       count(distinct s.game_id)                        as games_played,
       count(s.id)                                      as rounds,
       coalesce(mb.balance, 0)                          as balance_cc,
       count(rr.id)                                     as redemptions
  from public.profiles p
  left join public.game_sessions s   on s.player_id = p.user_id
  left join public.reward_redemptions rr on rr.player_id = p.user_id
  left join lateral (select sum(delta_cc) as balance from public.coin_transactions where player_id = p.user_id) mb on true
 group by p.nickname, mb.balance
 order by balance_cc desc;

-- 8. Mission / achievement completion, to see whether the goals were calibrated for real play.
select m.title_th,
       count(mp.id)                                  as players_with_progress,
       count(mp.completed_at)                        as completions
  from public.missions m
  left join public.mission_progress mp on mp.mission_id = m.id
 group by m.title_th
 order by completions desc;

select a.title_th,
       count(pa.player_id) as unlocked_by
  from public.achievements a
  left join public.player_achievements pa on pa.achievement_id = a.id
 group by a.title_th
 order by unlocked_by desc;
