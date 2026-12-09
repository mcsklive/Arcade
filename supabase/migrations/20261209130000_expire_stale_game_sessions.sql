-- Sessions that are never scored stay `active` forever, which makes play history misleading and
-- lets a stale session be scored days later. This sweeper closes them as `expired`.
--
-- Rules: only rows still `active` and older than the per-game `max_session_seconds` (plus a
-- generous grace window, default 1 hour) are touched. Completed sessions are never modified, and
-- `completed_at` stays NULL because the table's check constraint ties it to status = 'completed'.

create or replace function public.arcade_expire_stale_sessions(p_grace_seconds integer default 3600)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_count integer;
begin
  if p_grace_seconds is null or p_grace_seconds < 0 or p_grace_seconds > 86400 then
    raise exception 'Invalid grace window';
  end if;

  with stale as (
    update public.game_sessions s
       set status = 'expired'
      from public.games g
     where g.id = s.game_id
       and s.status = 'active'
       and s.started_at < now() - make_interval(secs => coalesce(g.max_session_seconds, 3600) + p_grace_seconds)
    returning s.id
  )
  select count(*) into v_count from stale;

  return v_count;
end;
$$;

revoke all on function public.arcade_expire_stale_sessions(integer) from public, anon, authenticated;
grant execute on function public.arcade_expire_stale_sessions(integer) to service_role;
