-- ---------------------------------------------------------------------------------------------
-- Close the arcade after the event (2026-12-10). NOT RUN YET — run it on the closing day.
--
-- Two independent switches, so the arcade can be closed without touching the data:
--   1. games.available_until   — the game stops accepting new sessions (`arcade_start_session`
--                                refuses a game outside its window) and the score submitter
--                                rejects the round.
--   2. rewards.available_until — the catalogue stops offering rewards; already-bought rewards stay
--                                in the players' bags so staff can still hand them over.
--
-- Replace the timestamp below with the real closing time (Asia/Bangkok). Keep every existing row:
-- nothing here deletes scores, coins or redemptions.
-- ---------------------------------------------------------------------------------------------

-- Preview first: what will close and what is already closed.
select id, available_from, available_until, is_enabled from public.games order by id;
select id, name_th, available_from, available_until, is_enabled, stock_remaining from public.rewards order by coin_price;

-- Then close both windows.
begin;

update public.games
   set available_until = timestamptz '2026-12-31 23:59:00+07'
 where available_until is null;

update public.rewards
   set available_until = timestamptz '2026-12-31 23:59:00+07'
 where available_until is null;

-- Sanity: nothing left open.
select 'open games' as what, count(*) as n from public.games where is_enabled and (available_until is null or available_until > now())
union all
select 'open rewards', count(*) from public.rewards where is_enabled and (available_until is null or available_until > now());

commit;

-- After this, the hand-over step is the only write left:
--   * reward_redemptions.status approved -> ready_for_collection -> collected, via
--     public.arcade_admin_resolve_redemption(...) with an admin session;
--   * no new CC is minted because no new score can be validated.
