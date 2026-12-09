-- Launch content for Christmas Office Arcade. Approved by owner (2026-12-09, Asia/Bangkok). Idempotent: safe to re-run.
-- Deliberately does NOT seed players, scores, sessions, coin ledger, progress, redemptions, leaderboard snapshots, or events.
-- completion_coin_reward stays 0 until game-specific score validators exist.

insert into public.games (id, title_th, category, description_th, is_enabled, difficulty, min_session_seconds, max_session_seconds, max_score, completion_coin_reward, scoring_rules, available_from)
values
  ('gift-catcher','ซานต้าจับของขวัญ','arcade','บังคับซานต้ารับของขวัญที่ตกลงมา ระวังถ่านและของอันตราย',true,'easy',15,300,100000,0,'{}'::jsonb,now()),
  ('whack-elf','ทุบเอลฟ์ซุกซน','arcade','แตะเอลฟ์ที่โผล่ขึ้นมาให้ทัน แต่อย่าเผลอทุบซานต้า',true,'medium',10,300,100000,0,'{}'::jsonb,now()),
  ('memory-match','จับคู่การ์ดคริสต์มาส','puzzle','พลิกการ์ด จดจำภาพ และจับคู่ให้ครบในจำนวนครั้งน้อยที่สุด',true,'medium',15,600,100000,0,'{}'::jsonb,now()),
  ('snowball-fight','สงครามปาหิมะ','arcade','เล็งและปาหิมะใส่เป้าหมายที่เคลื่อนไหว พร้อมจัดการกระสุน',true,'hard',15,300,100000,0,'{}'::jsonb,now()),
  ('decorate-tree','ตกแต่งต้นคริสต์มาส','party','จัดวางของประดับบนต้นไม้ แล้วสร้างสไตล์คริสต์มาสในแบบของคุณ',true,'easy',15,600,100000,0,'{}'::jsonb,now()),
  ('lucky-wheel','วงล้อนำโชคซานต้า','party','หมุนวงล้อเพื่อรับโจทย์สนุก ๆ ในศูนย์เกมเดิม',true,'easy',5,120,100000,0,'{}'::jsonb,now()),
  ('xmas-quiz','ตอบคำถามคริสต์มาส','quiz','ทดสอบความรู้รอบตัวและเกร็ดความรู้เกี่ยวกับเทศกาล',true,'medium',10,300,100000,0,'{}'::jsonb,now()),
  ('reindeer-race','แข่งกวางเรนเดียร์','racing','เร่งความเร็วพุ่งเข้าเส้นชัยในเกมแข่งกวางจากศูนย์เดิม',true,'hard',10,300,100000,0,'{}'::jsonb,now())
on conflict (id) do nothing;

insert into public.achievements (id, title_th, description_th, icon, reward_cc, requirement, is_enabled)
values
  ('first-game','หิมะแรก','เล่นเกมแรกจนจบ','❄️',10,'{"type":"games_completed","gte":1}'::jsonb,true),
  ('five-plays','ผู้ช่วยซานต้า','เล่นเกมครบ 5 ครั้ง','🧝',25,'{"type":"games_completed","gte":5}'::jsonb,true),
  ('gift-hunter-100','นักล่าของขวัญ','เก็บของขวัญสะสมครบ 100 ชิ้น','🎁',50,'{"type":"gifts_collected","gte":100}'::jsonb,true),
  ('quiz-star-10','อัจฉริยะคริสต์มาส','ตอบคำถามถูกครบ 10 ข้อ','🧠',50,'{"type":"quiz_correct","gte":10}'::jsonb,true),
  ('verified-reward','ดาวนำโชค','ได้รับรางวัลพิเศษที่ผ่านการตรวจสอบ','🌟',100,'{"type":"verified_reward","gte":1}'::jsonb,true),
  ('leaderboard-entry','แชมป์คริสต์มาส','ติดอันดับตารางคะแนน','🏆',100,'{"type":"leaderboard_entry","gte":1}'::jsonb,true),
  ('all-eight-games','ขาประจำอาร์เคด','เล่นเกมหลักครบทั้ง 8 เกม','🎮',75,'{"type":"distinct_games_completed","gte":8}'::jsonb,true),
  ('memory-master','ความจำเป็นเลิศ','ทำเกมจับคู่ตามเงื่อนไขที่กำหนด','🧩',25,'{"type":"memory_match_condition","gte":1}'::jsonb,true)
on conflict (id) do nothing;

insert into public.missions (id, title_th, description_th, mission_type, requirement, reward_cc, is_daily, timezone, starts_at, is_enabled)
values
  ('a1000001-0000-4000-8000-000000000001','เล่นเกมแรกของวัน','เล่นเกมใดก็ได้จนจบ 1 เกม','play_any_game','{"games_completed":1}'::jsonb,10,true,'Asia/Bangkok',now() - interval '1 day',true),
  ('a1000001-0000-4000-8000-000000000002','มาราธอนประจำวัน','เล่นเกมใดก็ได้จนจบ 3 เกมในวันเดียว','play_multiple_games','{"games_completed":3}'::jsonb,25,true,'Asia/Bangkok',now() - interval '1 day',true),
  ('a1000001-0000-4000-8000-000000000003','แชมป์ควิซคริสต์มาส','ทำเกมตอบคำถามคริสต์มาสให้จบ 1 ครั้ง','finish_specific_game','{"game_id":"xmas-quiz","games_completed":1}'::jsonb,15,true,'Asia/Bangkok',now() - interval '1 day',true)
on conflict (id) do nothing;

insert into public.rewards (id, name_th, description_th, category, coin_price, stock_remaining, is_enabled, requires_collection)
values
  ('b2000001-0000-4000-8000-000000000001','อวาตาร์ซานต้าทอง','กรอบอวาตาร์ซานต้าสีทองสำหรับโปรไฟล์','avatar',150,null,true,false),
  ('b2000001-0000-4000-8000-000000000002','ฉายาผู้ช่วยซานต้า','ฉายาพิเศษแสดงบนโปรไฟล์และตารางคะแนน','title',100,null,true,false),
  ('b2000001-0000-4000-8000-000000000003','พื้นหลังหิมะโปรไฟล์','ธีมพื้นหลังหิมะสำหรับหน้าโปรไฟล์','theme',200,null,true,false),
  ('b2000001-0000-4000-8000-000000000004','เอฟเฟกต์ประกายดาว','เอฟเฟกต์ประกายดาวสำหรับหน้าจบเกม','effect',250,null,true,false)
on conflict (id) do nothing;
