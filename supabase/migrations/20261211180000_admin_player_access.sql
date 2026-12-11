-- Phase 11: account access management.
--
-- Admin sets a player's role ('player' | 'admin') and account_status ('active' | 'suspended')
-- from the site instead of the dashboard. A suspended profile is rejected by every Edge
-- Function's requirePlayer() check, so suspension is the real lock-out switch. Rules, all enforced here rather than in the
-- browser:
--   * the caller must be an active admin (re-checked inside the function, not trusted from the JWT
--     alone);
--   * nobody can change their own access, so an admin can never demote or lock themselves out;
--   * the last active admin cannot be demoted or suspended;
--   * every change writes admin_audit_logs with the before/after values.
--
-- The existing trigger arcade_block_sensitive_profile_edits still blocks any client-side write to
-- role/account_status; this function runs as the table owner and is granted only to service_role,
-- which the Edge Function holds.

create or replace function public.arcade_admin_set_player_access(
  p_actor_id uuid,
  p_player_id uuid,
  p_role text default null,
  p_account_status public.arcade_player_status default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  actor_role text;
  actor_status public.arcade_player_status;
  before_row public.profiles;
  other_active_admins integer;
  next_role text;
  next_status public.arcade_player_status;
begin
  if p_actor_id is null or p_player_id is null then
    raise exception 'missing ids';
  end if;
  if p_role is not null and p_role not in ('player', 'admin') then
    raise exception 'invalid role';
  end if;

  select role, account_status into actor_role, actor_status
    from public.profiles where user_id = p_actor_id;
  if actor_role is null then
    raise exception 'actor profile not found';
  end if;
  if actor_role <> 'admin' or actor_status <> 'active' then
    raise exception 'not an active admin';
  end if;

  if p_actor_id = p_player_id then
    raise exception 'admins cannot change their own access';
  end if;

  select * into before_row from public.profiles where user_id = p_player_id;
  if before_row.user_id is null then
    raise exception 'player not found';
  end if;

  next_role := coalesce(p_role, before_row.role);
  next_status := coalesce(p_account_status, before_row.account_status);

  if next_role = before_row.role and next_status = before_row.account_status then
    return jsonb_build_object(
      'userId', p_player_id,
      'role', before_row.role,
      'accountStatus', before_row.account_status,
      'changed', false
    );
  end if;

  -- Never leave the site without a working admin.
  if before_row.role = 'admin' and before_row.account_status = 'active'
     and (next_role <> 'admin' or next_status <> 'active') then
    select count(*) into other_active_admins
      from public.profiles
     where role = 'admin' and account_status = 'active' and user_id <> p_player_id;
    if other_active_admins = 0 then
      raise exception 'cannot remove the last active admin';
    end if;
  end if;

  update public.profiles
     set role = next_role,
         account_status = next_status,
         updated_at = now()
   where user_id = p_player_id;

  insert into public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
  values (
    p_actor_id,
    'player_access_update',
    'profile',
    p_player_id::text,
    jsonb_build_object(
      'nickname', before_row.nickname,
      'before', jsonb_build_object('role', before_row.role, 'accountStatus', before_row.account_status),
      'after', jsonb_build_object('role', next_role, 'accountStatus', next_status),
      'note', left(coalesce(p_note, ''), 200)
    )
  );

  return jsonb_build_object(
    'userId', p_player_id,
    'role', next_role,
    'accountStatus', next_status,
    'changed', true
  );
end;
$$;

revoke all on function public.arcade_admin_set_player_access(uuid, uuid, text, public.arcade_player_status, text) from public, anon, authenticated;
grant execute on function public.arcade_admin_set_player_access(uuid, uuid, text, public.arcade_player_status, text) to service_role;

-- Admins may read every profile row (already allowed by profiles_select_self_or_admin) and the
-- audit log (audit_read_admin). Nothing else changes: players still cannot touch role/status.
comment on function public.arcade_admin_set_player_access(uuid, uuid, text, public.arcade_player_status, text)
  is 'Admin-only role/account-status change with audit log, self-change guard and last-admin guard.';
