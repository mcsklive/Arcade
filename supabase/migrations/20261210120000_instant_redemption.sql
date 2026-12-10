-- ---------------------------------------------------------------------------------------------
-- Instant redemption (2026-12-10)
--
-- Product decisions from the brief:
--   1. there is no approval queue any more — pressing "confirm" on the pop-up *is* the decision,
--      so the ledger entry and the redemption row are written already approved;
--   2. one redemption of a given reward per account, enforced by a unique index (not by the UI);
--   3. a reward goes straight into the player's wallet, so it can never be "rejected" later and
--      stock is only ever returned when the coins are refunded.
--
-- Left in place on purpose:
--   * the status enum and its extra values (a redemption still moves approved -> ready_for_collection
--     -> collected when a physical prize is handed over);
--   * `arcade_resolve_redemption` / `arcade_admin_resolve_redemption` / the queue view — they stay
--     for the hand-over step and are no longer reachable from the player UI. Rejecting a row that is
--     already approved is a *refund of a delivered reward*, so nothing in the new flow calls it.
--   * the five smoke-test rows from phase 9 all sit on the same player+reward pair, so the rule starts
--     at the cutover: rows requested before 2026-12-10 stay as audit trail and do not consume the
--     player's one attempt (product decision 2026-12-10: "start counting fresh").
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
  v_already boolean := false;
  v_cutover constant timestamptz := '2026-12-10 00:00:00+00';
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 or char_length(p_idempotency_key) > 128 then
    raise exception 'Invalid idempotency key';
  end if;

  -- Replay of the same request: return what happened, never a second redemption.
  select * into v_existing from public.reward_redemptions where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.player_id <> p_player_id or v_existing.reward_id <> p_reward_id then
      raise exception 'Idempotency key conflict';
    end if;
    return jsonb_build_object('redemption_id', v_existing.id, 'reference_code', v_existing.reference_code,
                              'status', v_existing.status::text, 'coin_cost', v_existing.coin_cost,
                              'balance', (select coalesce(sum(delta_cc),0) from public.coin_transactions where player_id = p_player_id),
                              'replayed', true);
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

  -- One redemption of this reward per account. Uses the index, so the answer is the same under
  -- concurrent taps; the check is repeated inside the insert's exception handler below.
  select true into v_already
    from public.reward_redemptions
   where player_id = p_player_id and reward_id = p_reward_id
     and status <> 'cancelled' and requested_at >= v_cutover
   limit 1;
  if coalesce(v_already, false) then raise exception 'Reward already redeemed by this account'; end if;

  select coalesce(sum(delta_cc), 0) into v_balance from public.coin_transactions where player_id = p_player_id;
  if v_balance < v_reward.coin_price then raise exception 'Insufficient Christmas Coins'; end if;

  v_reference := upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));

  begin
    insert into public.reward_redemptions(reference_code, player_id, reward_id, coin_cost, idempotency_key,
                                          status, resolved_at, admin_note)
    values (v_reference, p_player_id, p_reward_id, v_reward.coin_price, p_idempotency_key,
            'approved', now(), 'ยืนยันการแลกโดยผู้เล่น (อนุมัติอัตโนมัติ)')
    returning id into v_redemption_id;
  exception when unique_violation then
    raise exception 'Reward already redeemed by this account';
  end;

  if v_reward.stock_remaining is not null then
    update public.rewards set stock_remaining = stock_remaining - 1, updated_at = now() where id = p_reward_id;
  end if;

  if v_reward.coin_price > 0 then
    insert into public.coin_transactions(player_id, transaction_type, delta_cc, related_reward_id, description_th, idempotency_key)
    values (p_player_id, 'reward_purchase', -v_reward.coin_price, p_reward_id,
            'แลกรางวัล ' || v_reward.name_th || ' (เข้ากระเป๋าแล้ว)', 'redeem:' || p_idempotency_key);
  end if;

  return jsonb_build_object('redemption_id', v_redemption_id, 'reference_code', v_reference,
                            'status', 'approved', 'coin_cost', v_reward.coin_price,
                            'balance', v_balance - v_reward.coin_price,
                            'reward_name', v_reward.name_th, 'replayed', false);
end;
$$;

revoke all on function public.arcade_redeem_reward(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.arcade_redeem_reward(uuid, uuid, text) to service_role;

-- One row per (account, reward) from the cutover on. Cancelled rows are excluded so a refund/cancel
-- does not burn the player's single attempt; the partial index is the hard guarantee behind the
-- check above.
create unique index if not exists reward_redemptions_one_per_reward
  on public.reward_redemptions (player_id, reward_id)
  where status <> 'cancelled' and requested_at >= '2026-12-10 00:00:00+00'::timestamptz;

-- Expiry only makes sense for rows that are still waiting on a human. With instant approval a row
-- is born approved, so this job now only sweeps `pending` rows left over from the old flow.
create or replace function public.arcade_expire_stale_redemptions(p_days integer default 14)
returns integer language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_row record; v_count integer := 0;
begin
  if p_days is null or p_days < 1 or p_days > 120 then raise exception 'Invalid window'; end if;
  for v_row in select id from public.reward_redemptions
               where status = 'pending' and requested_at < now() - make_interval(days => p_days)
  loop
    perform public.arcade_resolve_redemption(v_row.id, 'cancelled', 'หมดอายุคำขอที่ค้างอยู่ก่อนเปลี่ยนระบบ');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.arcade_expire_stale_redemptions(integer) from public, anon, authenticated;
grant execute on function public.arcade_expire_stale_redemptions(integer) to service_role;

comment on table public.reward_redemptions is
  'Instant redemptions since 2026-12-10: a row is created already approved and the reward is in the wallet. One row per player+reward from the cutover on (index reward_redemptions_one_per_reward).';
