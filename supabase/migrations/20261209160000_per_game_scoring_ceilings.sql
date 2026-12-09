-- ---------------------------------------------------------------------------------------------
-- Per-game score ceilings (2026-12-09)
-- Every game previously shared max_score = 100000 with an 800 pts/s plausibility ceiling, so a
-- 100,000 score was accepted even in a 300-second round. These values come from each game's
-- stated round length and a realistic human action rate, with headroom for expert play:
--   gift-catcher   60 s  50 pts/s  ->  3,000
--   whack-elf      45 s  40 pts/s  ->  2,000
--   memory-match  120 s  25 pts/s  ->  3,000
--   snowball-fight 60 s  40 pts/s  ->  2,500
--   decorate-tree 120 s  15 pts/s  ->  2,000
--   lucky-wheel    30 s  50 pts/s  ->  1,500
--   xmas-quiz      60 s  20 pts/s  ->  1,200
--   reindeer-race  90 s  60 pts/s  ->  5,000
-- max_points_per_second keeps the same numbers as a second guard, so a score that claims to have
-- reached the ceiling faster than a human could is still rejected as implausible.
-- ---------------------------------------------------------------------------------------------

update public.games g
   set max_score = v.max_score,
       scoring_rules = jsonb_set(
         jsonb_set(coalesce(g.scoring_rules, '{}'::jsonb) || jsonb_build_object('server_validation',
           jsonb_build_object(
             'scheme', 'range',
             'min', 0,
             'max', v.max_score,
             'duration_tolerance_seconds', 15,
             'max_points_per_second', v.rate
           )), '{server_validation,max}', to_jsonb(v.max_score), true),
         '{server_validation,max_points_per_second}', to_jsonb(v.rate), true
       ),
       updated_at = now()
  from (values
    ('gift-catcher', 3000, 50),
    ('whack-elf', 2000, 40),
    ('memory-match', 3000, 25),
    ('snowball-fight', 2500, 40),
    ('decorate-tree', 2000, 15),
    ('lucky-wheel', 1500, 50),
    ('xmas-quiz', 1200, 20),
    ('reindeer-race', 5000, 60)
  ) as v(id, max_score, rate)
 where g.id = v.id;
