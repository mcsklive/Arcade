-- Live scheduler configuration for the two Arcade maintenance jobs (applied 2026-12-09).
-- Times are UTC: 10:10, 10:20 and 10:30 Asia/Bangkok. Both routines are idempotent, so re-running is safe.

create extension if not exists pg_cron;

select cron.unschedule('arcade_refresh_leaderboard')
 where exists (select 1 from cron.job where jobname = 'arcade_refresh_leaderboard');
select cron.schedule('arcade_refresh_leaderboard', '10 3 * * *',
  $$select public.arcade_refresh_leaderboard_snapshots(100);$$);

select cron.unschedule('arcade_expire_sessions')
 where exists (select 1 from cron.job where jobname = 'arcade_expire_sessions');
select cron.schedule('arcade_expire_sessions', '20 3 * * *',
  $$select public.arcade_expire_stale_sessions(3600);$$);

select cron.unschedule('arcade_expire_redemptions')
 where exists (select 1 from cron.job where jobname = 'arcade_expire_redemptions');
select cron.schedule('arcade_expire_redemptions', '30 3 * * *',
  $$select public.arcade_expire_stale_redemptions(14);$$);
