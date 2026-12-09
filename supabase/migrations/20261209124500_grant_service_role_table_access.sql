-- The Arcade Edge Functions authenticate as `service_role` and read/write through PostgREST.
-- The initial schema granted table privileges only to `authenticated`, and a REVOKE ... FROM anon,
-- authenticated does not affect service_role, but no GRANT was ever issued to it either. Every
-- service-role table access therefore failed with 42501 "permission denied" even though the
-- SECURITY DEFINER RPCs kept working. Grant exactly what the functions need, nothing more.
--
-- Triggers still reject ledger mutation (arcade_reject_ledger_mutation) and RLS policies continue
-- to scope end-user access; service_role keeps bypassrls for server-side validation only.

grant select, insert, update on public.profiles to service_role;
grant select on public.games, public.achievements, public.missions, public.rewards,
  public.arcade_events, public.event_participants, public.leaderboard_snapshots,
  public.admin_audit_logs to service_role;
grant select, insert, update on public.game_sessions to service_role;
grant select, insert on public.game_scores to service_role;
grant select, insert on public.coin_transactions to service_role;
grant select, insert, update on public.player_achievements, public.mission_progress to service_role;
grant select, insert, update on public.reward_redemptions to service_role;
grant select, insert, delete on public.arcade_rate_limits to service_role;
grant insert on public.admin_audit_logs to service_role;

-- Sequences are irrelevant here (all keys are text/uuid), so no sequence grants are needed.
