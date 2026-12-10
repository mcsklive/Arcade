-- Launch-night economy pass (owner approved 2026-12-10).
--
-- Problem: the cheapest reward in the shop cost 100 CC, while a casual first evening earned about
-- 105 CC (daily missions 50 + first-session achievements 45 + 3-4 finished games at 3-8 CC each).
-- A part-time player could therefore buy at most one thing, which makes the reward shelf feel like
-- decoration. Both sides move a little instead of one big swing: rewards get cheaper, and the
-- mission/achievement payouts get a small raise.
--
-- Untouched on purpose: existing balances, past coin_transactions rows, redemptions, and the
-- per-game completion rewards (3-8 CC) — those still come only from server-side RPCs.

update public.rewards set coin_price = case id::text
  when 'b2000001-0000-4000-8000-000000000002' then 80   -- ฉายาผู้ช่วยซานต้า (was 100)
  when 'b2000001-0000-4000-8000-000000000001' then 120  -- อวาตาร์ซานต้าทอง (was 150)
  when 'b2000001-0000-4000-8000-000000000003' then 160  -- พื้นหลังหิมะโปรไฟล์ (was 200)
  when 'b2000001-0000-4000-8000-000000000004' then 200  -- เอฟเฟกต์ประกายดาว (was 250)
  else coin_price end
where id::text like 'b2000001-%';

update public.missions set reward_cc = case id::text
  when 'a1000001-0000-4000-8000-000000000001' then 15   -- เล่นเกมแรกของวัน (was 10)
  when 'a1000001-0000-4000-8000-000000000002' then 30   -- มาราธอนประจำวัน (was 25)
  when 'a1000001-0000-4000-8000-000000000003' then 20   -- แชมป์ควิซคริสต์มาส (was 15)
  else reward_cc end
where id::text like 'a1000001-%';

update public.achievements set reward_cc = case id
  when 'first-game' then 15         -- was 10
  when 'five-plays' then 30         -- was 25
  when 'memory-master' then 30      -- was 25
  when 'gift-hunter-100' then 60    -- was 50
  when 'quiz-star-10' then 60       -- was 50
  when 'all-eight-games' then 90    -- was 75
  when 'leaderboard-entry' then 120 -- was 100
  when 'verified-reward' then 120   -- was 100
  else reward_cc end;
