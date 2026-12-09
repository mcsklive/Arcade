-- ---------------------------------------------------------------------------------------------
-- Redemption flow (2026-12-09)
-- Coins are debited when the request is created, so a pending request can never be double-spent.
-- Rejecting/cancelling refunds with an idempotent ledger key; approving only moves the status.
-- `search_path` includes `extensions` because pgcrypto lives there on Supabase.
-- ---------------------------------------------------------------------------------------------

drop function if exists public.arcade_redeem_reward(uuid, uuid, text);

create function public.arcade_redeem_reward(p_player_id uuid, p_reward_id uuid, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_existing public.reward_redemptions%rowtype;
  v_reward public.rewards%rowtype;
  v_balance bigint;
  v_redemption_id uuid;
  v_reference text;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 or char_length(p_idempotency_key) > 128 then
    raise exception 'Invalid idempotency key';
  end if;

  select * into v_existing from public.reward_redemptions where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.player_id <> p_player_id or v_existing.reward_id <> p_reward_id then
      raise exception 'Idempotency key conflict';
    end if;
    return jsonb_build_object('redemption_id', v_existing.id, 'reference_code', v_existing.reference_code,
                              'status', v_existing.status::text, 'coin_cost', v_existing.coin_cost,
                              'balance', (select coalesce(sum(delta_cc),0) from public.coin_transactions where player_id = p_player_id));
  end if;

  perform 1 from public.profiles where user_id = p_player_id and account_status = 'active' for update;
  if not found then raise exception 'Player is not eligible'; end if;

  select * into v_reward from public.rewards where id = p_reward_id for update;
  if not found or not v_reward.is_enabled then raise exception 'Reward is unavailable'; end if;
  if (v_reward.available_from is not null and v_reward.available_from > now()) or
     (v_reward.available_until is not null and v_reward.available_until <= now()) then
    raise exception 'Reward is unavailable';
  end if;
  if v_reward.stock_remaining is not null and v_reward.stock_remaining <= 0 then raise exception 'Reward is out of stock'; end if;

  select coalesce(sum(delta_cc), 0) into v_balance from public.coin_transactions where player_id = p_player_id;
  if v_balance < v_reward.coin_price then raise exception 'Insufficient Christmas Coins'; end if;

  v_reference := upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));
  insert into public.reward_redemptions(reference_code, player_id, reward_id, coin_cost, idempotency_key)
  values (v_reference, p_player_id, p_reward_id, v_reward.coin_price, p_idempotency_key)
  returning id into v_redemption_id;

  if v_reward.stock_remaining is not null then
    update public.rewards set stock_remaining = stock_remaining - 1, updated_at = now() where id = p_reward_id;
  end if;

  if v_reward.coin_price > 0 then
    insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_reward_id, description_th, idempotency_key)
    values (p_player_id, 'reward_purchase', -v_reward.coin_price, p_reward_id,
            'แลกรางวัล ' || v_reward.name_th || ' (รอเจ้าหน้าที่อนุมัติ)', 'redeem:' || p_idempotency_key);
  end if;

  return jsonb_build_object('redemption_id', v_redemption_id, 'reference_code', v_reference,
                            'status', 'pending', 'coin_cost', v_reward.coin_price,
                            'balance', v_balance - v_reward.coin_price);
end;
$$;

revoke all on function public.arcade_redeem_reward(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.arcade_redeem_reward(uuid, uuid, text) to service_role;

create or replace function public.arcade_resolve_redemption(p_redemption_id uuid, p_status text, p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_row public.reward_redemptions%rowtype;
  v_target public.arcade_redemption_status;
  v_refunded boolean := false;
begin
  if p_status not in ('approved', 'ready_for_collection', 'collected', 'rejected', 'cancelled') then
    raise exception 'Unsupported redemption status';
  end if;
  v_target := p_status::public.arcade_redemption_status;

  select * into v_row from public.reward_redemptions where id = p_redemption_id for update;
  if not found then raise exception 'Redemption not found'; end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('redemption_id', v_row.id, 'status', v_row.status::text, 'refunded', false, 'note', 'already resolved');
  end if;

  update public.reward_redemptions
     set status = v_target, admin_note = coalesce(p_admin_note, admin_note), updated_at = now(),
         resolved_at = case when v_target in ('collected', 'rejected', 'cancelled') then now() else null end
   where id = p_redemption_id;

  if v_target in ('rejected', 'cancelled') then
    if v_row.coin_cost > 0 then
      insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_reward_id, description_th, idempotency_key)
      values (v_row.player_id, 'refund', v_row.coin_cost, v_row.reward_id,
              'คืนเหรียญจากการแลกรางวัล ' || v_row.reference_code, 'refund:' || v_row.id::text)
      on conflict (idempotency_key) do nothing;
      v_refunded := found;
    end if;
    if exists (select 1 from public.rewards where id = v_row.reward_id and stock_remaining is not null) then
      update public.rewards set stock_remaining = stock_remaining + 1, updated_at = now() where id = v_row.reward_id;
    end if;
  end if;

  return jsonb_build_object('redemption_id', v_row.id, 'status', v_target::text, 'refunded', v_refunded);
end;
$$;

revoke all on function public.arcade_resolve_redemption(uuid, text, text) from public, anon, authenticated;
grant execute on function public.arcade_resolve_redemption(uuid, text, text) to service_role;

-- Pending requests older than N days are cancelled and refunded by the daily job.
create or replace function public.arcade_expire_stale_redemptions(p_days integer default 14)
returns integer language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_row record; v_count integer := 0;
begin
  if p_days is null or p_days < 1 or p_days > 120 then raise exception 'Invalid window'; end if;
  for v_row in select id from public.reward_redemptions
               where status = 'pending' and requested_at < now() - make_interval(days => p_days)
  loop
    perform public.arcade_resolve_redemption(v_row.id, 'cancelled', 'หมดอายุการรออนุมัติ');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.arcade_expire_stale_redemptions(integer) from public, anon, authenticated;
grant execute on function public.arcade_expire_stale_redemptions(integer) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Staff queue + audited decisions
-- ---------------------------------------------------------------------------------------------
create or replace view public.arcade_redemption_queue as
select r.id, r.reference_code, r.player_id, p.nickname, p.avatar,
       r.reward_id, w.name_th as reward_name, w.category, w.coin_price,
       r.coin_cost, r.status, r.admin_note, r.requested_at, r.updated_at, r.resolved_at
  from public.reward_redemptions r
  join public.profiles p on p.user_id = r.player_id
  join public.rewards w on w.id = r.reward_id
 where r.status in ('pending', 'approved', 'ready_for_collection');

revoke all on public.arcade_redemption_queue from public, anon, authenticated;
grant select on public.arcade_redemption_queue to service_role;

create or replace function public.arcade_admin_resolve_redemption(
  p_actor_id uuid,
  p_redemption_id uuid,
  p_status text,
  p_admin_note text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_actor public.profiles%rowtype;
  v_result jsonb;
begin
  if p_actor_id is null then raise exception 'Actor is required'; end if;
  select * into v_actor from public.profiles where user_id = p_actor_id;
  if not found or v_actor.role <> 'admin' or v_actor.account_status <> 'active' then
    raise exception 'Actor is not an active admin';
  end if;
  if length(coalesce(p_admin_note, '')) > 500 then raise exception 'Note is too long'; end if;

  v_result := public.arcade_resolve_redemption(p_redemption_id, p_status, p_admin_note);

  insert into public.admin_audit_logs(actor_id, action, entity_type, entity_id, details)
  values (p_actor_id, 'redemption_' || p_status, 'reward_redemption', p_redemption_id::text, v_result);

  return v_result;
end;
$$;

revoke all on function public.arcade_admin_resolve_redemption(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.arcade_admin_resolve_redemption(uuid, uuid, text, text) to service_role;
