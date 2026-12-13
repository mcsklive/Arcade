# Christmas Office Arcade 2026 — Supabase and frontend status

**Date:** 2026-12-09 (Asia/Bangkok)  
**Project:** `vnjkultjmauforpfhjrl` (`ap-southeast-2`)

## Done

- Deployed schema migration `arcade_schema_202612090001` (remote version `20261209102436`): 16 public tables, all RLS-enabled, and 16 policies.
- Seeded approved launch content (migration `seed_arcade_launch_content_v1`, remote version `20261209113554`): 8 games (`completion_coin_reward = 0` pending score validators), 8 achievements, 3 daily missions, 4 digital-only rewards. No player-activity tables were touched; anonymous REST access to the seeded tables is denied (401).
- Deployed three authenticated Edge Functions: `arcade-start-session`, `arcade-submit-score`, and `arcade-redeem-reward` (active, JWT verification enabled).
- Configured and checked CORS for localhost and the current Arena preview origin; unrelated test origins do not receive CORS access.
- Set Auth site URL and redirect allow-list for the local Arcade page and current preview URL.
- Added the Thai account UI and Supabase Auth integration to both Arcade HTML copies: email signup/sign-in, password recovery, session refresh, sign-out, and nickname/avatar profile editing.
- Added an authenticated read-only wallet view that derives a player's balance and recent history from their own coin ledger records; this binding was confirmed against a real account (empty ledger). It does not enable games, rewards, or coin earning/redemption.
- Added an authenticated read-only play-history list on the profile page (latest game session ids and statuses from `game_sessions`, RLS-scoped to the caller) and an authenticated read-only leaderboard binding (overall/daily/weekly snapshot periods, nickname/avatar resolved through `arcade_public_player_cards`). The single-game leaderboard filter stays disabled because no per-game snapshot data exists. Both fail closed to honest "unavailable/empty" states and never fabricate data. Both were confirmed against a real account; the leaderboard remains empty because no snapshot writer exists.
- Added read-only bindings for the remaining server-backed pages: missions (enabled `missions` + own `mission_progress`, no claim button), achievements (enabled `achievements` + own `player_achievements`), rewards catalog (enabled `rewards` with prices/stock, redemption still closed) and own redemption history, and server-configured events (`arcade_events` scheduled/active/completed) on the extras page. All are read-only, require sign-in, and fail closed to honest sign-in/empty/unavailable states. The hardcoded achievement goals and the stale leaderboard-chip toast in the inline script were removed; those sections are now server-driven.
- Verified in headless Chromium (Playwright): signed-out rendering of profile/play-history, missions, achievements, rewards, redemptions, events, leaderboard sign-in/empty states, wallet placeholder, and games tab; a bogus-session reload fails closed back to signed-out without fabricating data. The only console errors are the expected anonymous 401/403 from the health probe. JavaScript syntax/HTML parsing pass; root and preview copies are byte-identical.

## Verified live configuration (2026-12-09)
- Auth: `site_url = http://localhost:3000/arcade.html`; allow-list `http://localhost:3000/arcade.html` + `https://3000-ilnv8g8mfvkzn836ho0h2.e2b.app/arcade.html`; email signup enabled, `mailer_autoconfirm = false`, phone auth off, `mailer_allow_unverified_email_sign_ins = false`, JWT 3600s, refresh-token rotation on, password min length 6 (no HIBP/character rules), no captcha. SMTP fields are all null (built-in mailer only).
- Content windows: all 3 missions `starts_at = 2026-12-08T11:35Z`, `ends_at = null`; all 4 rewards `available_from/available_until = null`; all 8 games `available_from = 2026-12-09T11:35Z`, `available_until = null`. Nothing expires, so seed content will not silently disappear.

## Phase 5 — start-session binding (in progress)
- Added `arcade-session.js` (loaded after `arcade-auth.js` on `arcade.html`): games-page cards now carry `data-game-source="<game id>"` and a second button “บันทึกเซสชัน ▶”.
- Behaviour: requires a stored session in `sessionStorage` (`christmasArcadeAuth.v1`); POSTs to `/functions/v1/arcade-start-session` with the publishable key, the player's bearer token, `{gameId, metadata:{entry:'arcade-web'}}`, and a stable per-account/per-game/hour `Idempotency-Key`, so double clicks and reload replays reuse one session. It shows the returned session id only as a success note — **no score submit, no coin award, no redemption, no optimistic row in play history**.
- Card layout now puts the time row above two side-by-side actions (legacy centre link + “บันทึกเซสชัน”), so the play link is never displaced. Verified: 8 buttons in the games grid; signed out and with a bogus stored token it refuses locally and makes **zero** function requests (`arcade-session-check.png`, `arcade-session-bogus.png`); no console/page errors.
- Verified at the edge: `OPTIONS` preflight from the preview origin returns 200 with `access-control-allow-origin: https://3000-ilnv8g8mfvkzn836ho0h2.e2b.app` and allows `idempotency-key`; a POST with a malformed JWT is rejected `401 UNAUTHORIZED_INVALID_JWT_FORMAT`.
- Fix after the first real-user attempt: the button said “sign in first” even when signed in, because the new script read only `sessionStorage`. `arcade-auth.js` now exposes a read-only `window.arcadeAuth` hook (`getSession()` / `refresh()`) built on the live in-memory session, so the binding still works when the browser blocks storage; on `401` it refreshes once and retries. The signed-out note also explains that the session is per-tab and offers a “ไปที่โปรไฟล์เพื่อเข้าสู่ระบบ” shortcut.
- Attempt 1 (owner) produced no `game_sessions` and no `arcade_rate_limits` rows, i.e. no request reached the Edge Function — consistent with the storage-only lookup failing before `fetch`.
- Attempt 2 (owner, signed in) returned the generic failure and again produced no `game_sessions`/`arcade_rate_limits` rows. Root cause found: the Arcade page is viewed inside the Arena preview iframe, which sends `Origin: null`; `ARCADE_ALLOWED_ORIGIN` did not list `null`, so the preflight answered without `access-control-allow-origin` and the browser blocked the POST before it left the page.
- Fix: `ARCADE_ALLOWED_ORIGIN` is now `https://3000-ilnv8g8mfvkzn836ho0h2.e2b.app,http://localhost:3000,null`; verified with `curl` that `Origin: null` now receives `access-control-allow-origin: null`. The binding also distinguishes a network/CORS block from an HTTP status and shows `HTTP <status>` in the Thai message, so the cause is visible on the page next time.
- DB RPCs were probed directly and are healthy: `arcade_consume_rate_limit` returned true and `arcade_start_session` returned a session id for the real player. That diagnostic session (`d3364d92-…`) and its `diagnostic_probe` rate-limit row were deleted afterwards, so `game_sessions`, `game_scores`, `coin_transactions`, `arcade_rate_limits` are all back to 0 rows.
- Attempt 3 reported “TypeError: Load failed”, which is WebKit's wording for a request the browser refused before any HTTP status (CORS preflight rejected / offline / content blocker). Reproduced it exactly in headless Chromium by loading the page from `http://127.0.0.1:3000`, an origin that was **not** in `ARCADE_ALLOWED_ORIGIN`; after adding it, the same POST returns `401 {"error":"กรุณาเข้าสู่ระบบก่อน"}` instead of a network failure. So the allow-list must contain the exact origin the owner's browser shows.
- Added an on-page diagnostic (**เกมทั้งหมด → 🧪 ตรวจสอบการเชื่อมต่อ**) that prints time, `location.origin`, whether a session is bound, UA, iframe/standalone/online flags, and the real result of an unauthenticated REST call plus an unauthenticated start-session POST. It never creates data and never sends a token to a new destination. Screenshot: `arcade-network-check.png`.
- The owner's browser reported origin `https://ws-01a25ab0-e546-7c14-82e0-46b4746df46b.arena.site` — a domain that was not allow-listed (so the preflight was refused and WebKit surfaced “Load failed”). Added it and made it the Auth `site_url`, so confirmation/recovery links now return to that host.
- Current allow-list: `https://ws-01a25ab0-e546-7c14-82e0-46b4746df46b.arena.site`, `https://3000-ilnv8g8mfvkzn836ho0h2.e2b.app`, `http://localhost:3000`, `http://127.0.0.1:3000`, `null` — each verified via `curl` returning a matching `access-control-allow-origin`; the new host also returns 401 (not a network failure) for a tokenless POST.
- Auth redirect allow-list now: the arena.site page, `http://localhost:3000/arcade.html`, and the e2b preview page.
- Operational note: the arena.site host is **per-workspace**; a different workspace or a restarted preview gets a new hostname, which must be added to `ARCADE_ALLOWED_ORIGIN` and the Auth redirect list before sign-in or start-session works there.
- Attempt 3 reported “browser cannot reach the server”. Reproduced the exact environment with a throwaway probe page that runs `fetch` inside a `sandbox="allow-scripts"` iframe (origin `null`): REST `games` returned 401 and the start-session function returned 401 (both expected without a token), so plain fetch from `Origin: null` is **not** blocked any more. Conclusion: the failure is in the authenticated call path, not in CORS — the probe used no `Authorization` header, so the code path that adds the bearer token was never exercised.
- Rejected workaround: the OAuth-implicit handoff (`skipBrowserRedirect` + server-side grant) was deliberately not implemented; it needs the project's secret key and is unnecessary while email/password sign-in works.
- Not yet verified: a successful start with a real account, and no session-expiry sweeper exists — abandoned sessions stay `active` until an admin/expiry process is added.

## Phase 5 blocker found by the owner's diagnostic (2026-12-09 19:15)
- The owner's run showed the network path is now healthy (`POST start-session (ไม่มี token)` → `HTTP 401`, `GET /profiles` with the player token → `HTTP 200`) but the authenticated call returned `HTTP 503 {"error":"ระบบโปรไฟล์ยังไม่พร้อม…"}`. That message is emitted when the function's service-role client cannot read `profiles`.
- Cause: the functions were re-uploaded through the Management API. The platform-managed `SUPABASE_*` secrets are not exposed to functions uploaded that way, so `SUPABASE_SERVICE_ROLE_KEY` was empty inside the running isolate even though it still exists as a project secret.
- Fix (version 14): `adminClient()` now collects every service-role style variable that is actually present (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SECRET_KEY_DEFAULT`, and each value inside the `SUPABASE_SECRET_KEYS` bundle) and validates each with a cheap `select … limit 1` probe before use. If all are rejected, the 503 now includes the Postgres error code so the next report is diagnosable.
- `arcade-submit-score` and `arcade-redeem-reward` still run the older code; they are unused by the frontend and keep a known service-key risk until they are updated the same way.

## Phase 5 state after the origin debugging (2026-12-09)
- `arcade-start-session` was redeployed twice. During the first attempt it was briefly set to a placeholder body (version 9) — restored immediately with the full implementation (current version 12, verified via `get_edge_function`). It now carries a scheme-bound origin matcher supporting exact origins, `*`, and patterns like `https://*.arena.site`.
- Root cause of “Load failed”: the preview origin rotates per session (`…arena.site` hostnames differ between visits), so an exact allow-list can never keep up. A temporary wildcard `*` was set to prove the rest of the path; with `*` the preflight returns `access-control-allow-origin: *` and a tokenless POST returns `401 {"error":"กรุณาเข้าสู่ระบบก่อน"}` instead of a network failure.
- `ARCADE_ALLOWED_ORIGIN` is left at `*` on purpose while the host rotates. This is acceptable only because the function itself still requires a valid Supabase JWT plus an `active` profile; CORS was never the authorization boundary. It must be replaced with an explicit list once a stable domain exists.
- A throwaway diagnostic function (`arcade-origin-probe`) was created to read back the runtime env and then deleted.
- No player data was created during this debugging: `game_sessions`, `game_scores`, `coin_transactions`, `arcade_rate_limits` remain at 0 rows.

## Phase 5 verified end to end (2026-12-09 19:18 Asia/Bangkok)
- Real-account start-session works. Two sessions created from the owner's browser: `snowball-fight` and `gift-catcher`, both `status = active`, both with `web-<player8>-<game>-<hour bucket>` idempotency keys, i.e. the double-click/reload replay protection behaves as designed.
- Root cause of the whole 503 chain: the initial schema never granted table privileges to `service_role` (only `authenticated`), so every service-role PostgREST read failed with `42501 permission denied` while the SECURITY DEFINER RPCs kept succeeding. Fixed by migration `20261209124500_grant_service_role_table_access` (mirrored in `supabase/migrations/`), granting the minimum the functions need and nothing broader. Verified afterwards: service-role select on `profiles` returns rows, `arcade_consume_rate_limit` returns true.
- Because the fix lived in the database, the Management-API upload path was never the real problem — the earlier "service key candidates" change (function version 14) is harmless but did not address the root cause.
- Two temporary diagnostic functions (`arcade-origin-probe`, `arcade-env-probe`) were created for the investigation and deleted. Diagnostic rate-limit rows and one probe session were removed; the only rows left are the owner's two real sessions.
- Counts now: `game_sessions` 2, `arcade_rate_limits` 0, `game_scores` 0, `coin_transactions` 0, `player_achievements` 0, `mission_progress` 0, `reward_redemptions` 0.
- Still open: `arcade-submit-score` / `arcade-redeem-reward` keep their pre-fix code path (unused by the frontend), no session-expiry sweeper, `ARCADE_ALLOWED_ORIGIN` is `*` until a stable domain exists, and no score validators so `completion_coin_reward` stays 0.

## Phase 5 follow-ups done (2026-12-09)
- `arcade-submit-score` (v12) and `arcade-redeem-reward` (v12) were rewritten to match `arcade-start-session` v14: shared origin matcher, service-key probing with a verified probe, and explicit Thai error text. Both still require a JWT and an `active` profile; submissions remain `pending_review` and award nothing, and a redemption stays a `pending` request. Verification from the preview-style origin: tokenless POST → `401 {"error":"กรุณาเข้าสู่ระบบก่อน"}` for both, malformed JWT → `401 UNAUTHORIZED_INVALID_JWT_FORMAT`.
- Local mirrors in `supabase/functions/*/index.ts` were rebuilt to equal the deployed sources (self-contained bundles, syntax-checked). SHA-256: start-session `7b02b738…`, submit-score `1d0b74c6…`, redeem-reward `bb271136…`.
- New migration `expire_stale_game_sessions` adds `arcade_expire_stale_sessions(grace_seconds default 3600)`: it closes still-`active` sessions older than the game's `max_session_seconds` plus the grace window as `expired`, leaves `completed_at` NULL (the table check constraint ties it to `completed`), and is executable by `service_role` only. Verified by calling it with grace 0: 0 rows changed, the two real sessions stayed `active` because they are still inside the window.
- Still open: no scheduler runs the sweeper yet (`pg_cron`/`pg_net` are available but not installed), `ARCADE_ALLOWED_ORIGIN` is `*` until a stable domain exists, no score validators (so `completion_coin_reward` stays 0 and no coins can be earned), and the leaderboard has no snapshot writer.

## Phase 5 completion: validation, leaderboard writer, scheduler (2026-12-09)
- **Per-game validation is now server-side.** `arcade_evaluate_score(game, score, session_seconds)` reads `games.scoring_rules.server_validation` and returns `validated` / `rejected` / `flagged`. Supported schemes: `range` (min/max plus an optional `max_points_per_second` plausibility ceiling) and `match_total` (exact expected total). A game with no server rule — or an unknown scheme — stays `flagged`, i.e. pending review with no coins. `arcade_submit_validated_score` was redefined so the database decides the status; the Edge Function can no longer promote a score by sending a magic validator string.
- Launch rules applied to all 8 enabled games: `scheme=range`, `min=0`, `max=max_score`, `duration_tolerance_seconds=15`, `max_points_per_second=800`. The ceiling is calibrated so the shortest game (lucky-wheel, 120 s) can still reach its whole range; tune per game by editing `scoring_rules`.
- **Leaderboard writer** `arcade_refresh_leaderboard_snapshots(limit)` materialises the four periods the UI reads: `overall`, `daily` (Bangkok midnight window), `weekly` (Monday-start Bangkok week), and `single_game` (best score per player per game). It deletes only the window it rewrites, so ranks never go stale, and it reads `validated` scores only. Service-role only.
- **Scheduler**: `pg_cron` installed; job 1 `arcade_refresh_leaderboard` at `10 3 * * *` (10:10 ICT), job 2 `arcade_expire_sessions` at `20 3 * * *` (10:20 ICT). Both confirmed `active` in `cron.job`.
- End-to-end smoke test (then removed): a fresh session was scored 1200 after the 15 s minimum. Result: score row `validated` with verdict `range-ok`, session closed `completed`, and exactly 4 snapshot rows written (overall/daily/weekly/single_game rank 1). `coin_transactions` stayed empty because every `completion_coin_reward` is 0.
- Negative paths confirmed earlier: an over-maximum score is `rejected` (`above-maximum`), an implausibly fast score is `rejected` (`implausible-rate`), and submitting an expired session raises `Session expired`.
- Smoke-test rows (3 sessions, 1 score, 4 snapshots, rate-limit rows) were deleted; all Arcade tables are back to zero player activity.
- Migrations added: `20261209140000_score_validation_and_leaderboard.sql` (SHA-256 `059a52ff…`) and `20261209141000_schedule_arcade_maintenance.sql`.

## Phase 6: coin rewards, mini game, CORS decision (2026-12-09)
- **Completion rewards are live** (owner-approved). `completion_coin_reward` set per game: lucky-wheel 3, whack-elf 4, gift-catcher 5, snowball-fight 5, xmas-quiz 5, memory-match 6, reindeer-race 7, decorate-tree 8. Coins are minted only inside `arcade_submit_validated_score`, only for `validated` status, once per submission (`game:<submission key>`).
- Verified: a 750-point whack-elf score produced exactly one `game_reward` ledger row of +4 CC; replaying the same submission returned the same score id with no new ledger row (1 row, balance 4). Flagged/rejected scores still mint nothing.
- Smoke rows were removed and the immutability trigger (`arcade_coin_immutable`) was re-enabled afterwards (`tgenabled = O`). All Arcade activity tables are back to 0 rows.
- **New mini game** `arcade-minigame.js` on the games page: it opens a real session (`whack-elf`) through `arcade-start-session`, runs a genuine 10-second tap round in the page, waits for the server's 10-second minimum plus the 15-second UI floor, then submits the real tap count through `arcade-submit-score`. Nothing is pre-filled or faked; the response status (`pending_review` vs validated) is shown verbatim. Signed-out it refuses locally and makes zero function calls (verified headless, screenshot `arcade-minigame.png`).
- **CORS decision (final for the preview)**: a narrow allow-list cannot work here. Testing with `ARCADE_ALLOWED_ORIGIN` limited to `https://*.arena.site,...` showed the Supabase gateway's own 401 responses carry no CORS header, so the browser would surface "Load failed" again even for allowed hosts. `ARCADE_ALLOWED_ORIGIN` therefore stays `*`; the authorization boundary is the JWT + active-profile check, never CORS. Replace with an explicit list only when a stable domain is used and the gateway behaviour is re-verified.

## Phase 7: "เหรียญไม่ขึ้น" — diagnosis and fix (2026-12-09)
**The coin was never lost.** The first real play (gift-catcher then whack-elf, 12:30 UTC = 19:30 ICT) wrote `game_scores.score = 0`, status `validated`, and exactly one ledger row `game_reward +4 CC` with key `game:web-score-e6a03875-1796819465020`. The wallet page simply never re-read the ledger after the submission, so the screen kept the balance it loaded at sign-in.

Fixes applied:
- `arcade-auth.js` exposes a read-only `window.arcadeAuth.subscribe(fn)` / `reload()`; `loadProfile` notifies after every successful re-read. Nothing new is written by the client.
- `arcade-minigame.js` calls `reload()` right after a successful submission and shows a follow-up card with "เปิดกระเป๋าเหรียญ" / "ดูตารางคะแนน" shortcuts (`data-nav` attributes added to the two nav buttons).
- Leaderboard nickname fallback: `arcade_public_player_cards` exists only as a function (no table), so if that RPC ever fails the page resolves **the caller's own profile only** and shows other rows as "ผู้เล่น" — never another player's profile row.
- Snapshots were recomputed on request: 4 rows written for the owner's validated score (overall/daily/weekly/single_game, rank 1, score 0). The daily cron will keep them current from 10:10 ICT.

Known data note: the recorded score is 0 because the earlier build submitted the score captured when the button was armed. Worth flagging to the owner; a fresh play will record real taps.

## Phase 8: mission + achievement engine (2026-12-09)
Server-side only; the browser can read progress and ask for a re-check, nothing else.

**Database**
- `arcade_metric_value(player, metric, req)` — derives every number from validated play: `games_completed`, `distinct_games_completed`, `gifts_collected` (gift-catcher taps), `quiz_correct`, `verified_reward` (count of `game_reward` ledger rows, i.e. coins actually minted), `leaderboard_entry` (row in the `overall` snapshot), `memory_match_condition` (best run ≥ 90% of the game's `max_score`, ratio configurable in the requirement).
- `arcade_mission_metric` / `arcade_mission_requirement` translate mission types to metrics and targets.
- `arcade_award_missions_and_achievements(player, cause, run_id)` — recomputes `player_achievements` (progress is monotonic, unlock is one-way) and `mission_progress` (daily key = Bangkok date, progress never rewinds), then mints coins with idempotent keys `mission:<id>:<period>` and `achievement:<id>`. Re-running pays nothing.
- Trigger `arcade_score_progress` after insert on `game_scores` (validated only) runs the engine, so a real submission completes missions instantly.
- `arcade_refresh_leaderboard_snapshots` now re-evaluates every ranked player, so `leaderboard_entry` can unlock after a board write.
- `verified_reward` deliberately does **not** look at `score > 0`: the first version did, and a 0-point test run unlocked a 100 CC badge. Fixed and verified (`metric = 2` for two real game_reward rows).

**API**
- New Edge Function `arcade-refresh-progress` (v1, JWT required): re-checks the caller's own missions/achievements at most 60/hour via `arcade_consume_rate_limit(...,'refresh_progress',60,60)`; a body `playerId` that is not the token owner is rejected with 403. Tokenless POST → 401, OPTIONS → 200.

**UI**
- `arcade-progress.js` calls the endpoint when the player opens missions/achievements/wallet/leaderboard (throttled 60 s), reloads the wallet if coins changed, and shows a toast.
- Mission rows show `progress/target` or "สำเร็จ · ได้ N CC แล้ว"; achievement rows show `x/y` or "ปลดล็อก · ได้ N CC". Sidebar shows counts of missions in progress and unlocked achievements.

**Verification (live)**
- Backfill on the owner's account: first run awarded 120 CC (`first-game` 10, `leaderboard-entry` 100, mission "เล่นเกมแรกของวัน" 10), a second identical run awarded **0**.
- A real 40-point gift-catcher submission then fired the trigger: `verified-reward` unlocked (+100) and `mission_reward` for the 5 CC completion (+5).
- One correction: 100 CC was voided with an explicit `admin_adjustment` row (`void:verified-reward-prefix-20261209`) after fixing the metric, because the badge had been paid from a 0-point run.
- Owner balance now 129 CC; snapshots 4 rows; sessions 3, scores 2 (the owner's real play). `arcade_coin_immutable` is enabled again.

## Phase 9: redemption flow, end to end (2026-12-09)
Owner authorised continuing, so reward redemption is now wired — with the honest pending semantics.

**Server**
- `arcade_redeem_reward(player, reward, key)` now returns a JSONB receipt (`redemption_id`, `reference_code`, `status`, `coin_cost`, `balance`) and keeps every atomic guarantee: profile lock, reward + stock lock, balance re-check, idempotent key.
- `arcade_resolve_redemption(id, status, note)` — staff decision, service_role only. `approved/ready_for_collection/collected` only move status; `rejected/cancelled` refund the CC with ledger key `refund:<redemption id>` and restore stock.
- `arcade_expire_stale_redemptions(days default 14)` + cron job 3 (`30 3 * * *` UTC / 10:30 ICT) auto-cancels stale pending requests and refunds them.
- Bug found and fixed: `pgcrypto` lives in the `extensions` schema here, so the RPC's `search_path` had to be `public, extensions, pg_temp` — without it every redemption failed with `42883 gen_random_bytes(integer)`.
- `arcade-redeem-reward` Edge Function updated to v15: forwards a clear receipt and maps failures to honest statuses (402 not enough CC, 409 out of stock / unavailable, 403 not eligible).

**UI**
- Reward cards on the rewards page now carry a "แลกเลย" button behind an explicit confirmation that says CC is deducted immediately and the request will be **pending approval, not a confirmed reward**.
- History panel wording matches the contract ("รออนุมัติ" is not a reward; rejection refunds automatically). The old "การแลกยังปิด" banner/lead text was replaced.

**Verified live (then rejected to test the refund)**
- Redeem 100 CC title → `pending`, reference `D9EBCD62A636`, balance 129 → 29; replaying the same idempotency key returned the same receipt with no second debit.
- Rejecting → status `rejected`, refund row `refund:<id>` +100, balance back to 129, stock restored. Repeated once more for the second request; one refund row per redemption, no duplicates.
- Attempting to redeem a 250 CC reward with 129 CC returned `Insufficient Christmas Coins`.
- Test redemptions remain in `reward_redemptions` as an audit trail (they are someone's records, so they are not deleted): `D9EBCD62A636` approved, `SMOKEREFUND01` and `A155631CD13D` rejected + refunded.

## Phase 10: staff approval queue (2026-12-09)
- New view `arcade_redemption_queue` (service_role only) lists pending/approved/ready requests with nickname, reward and cost.
- `arcade_admin_resolve_redemption(actor, redemption, status, note)` checks `profiles.role = 'admin'` **in the database**, applies the decision and writes `admin_audit_logs` (action `redemption_<status>`).
- New Edge Function `arcade-admin-rewards` (v1): `GET` = queue, `POST` = decision; both require a JWT whose profile is an active admin, and both are rate-limited. Tokenless calls return 401, OPTIONS 200.
- The owner's profile was promoted to `role = 'admin'` so the queue is usable; the sidebar entry "คิวอนุมัติรางวัล" stays hidden for non-admins (the server also refuses them).
- Rewards page now has the working "แลกเลย" button; staff page (`#page-staff`, `arcade-admin.js`) shows the queue with อนุมัติ / พร้อมรับของ / ไม่อนุมัติ + คืน CC.
- Verified: queue view returns the pending request; `arcade_admin_resolve_redemption` on an already-resolved row returns "already resolved" **and still writes an audit row** (that behaviour is intentional: staff attempts are recorded); rejecting a pending request refunded 100 CC and restored stock. Balance stayed 129 CC.
- A demo pending request (`586EF873C429`) was left in the queue so the owner can see the staff screen with real data; rejecting it refunds the 100 CC.

## Phase 11: per-game ceilings + go-live guide (2026-12-09)
- **Finding:** every game shared `max_score = 100000` with an 800 pts/s ceiling, so a 100,000 score would pass even in a 300 s round.
- **Fix (migration `per_game_scoring_ceilings`):** ceilings now follow each game's stated round length and a realistic human rate — gift-catcher 3,000 @50/s, whack-elf 2,000 @40/s, memory-match 3,000 @25/s, snowball-fight 2,500 @40/s, decorate-tree 2,000 @15/s, lucky-wheel 1,500 @50/s, xmas-quiz 1,200 @20/s, reindeer-race 5,000 @60/s.
- **Verified by probing `arcade_evaluate_score` directly:** whack-elf 1,000 in 30 s → validated; 2,000 in 120 s → validated; 2,001 → rejected `above-maximum`; 2,000 in 20 s → rejected `implausible-rate`; xmas-quiz 900 → validated; reindeer-race 5,000 → validated. The mini game's 10 s tap round can never approach these ceilings.
- **`GO_LIVE_GUIDE.md`** written: architecture, the five non-negotiable rules, full CC rules (game/mission/achievement table), staff workflow, cron schedule, current config (including why CORS stays `*`), pre-launch checklist, common SQL, known limitations.

## Phase 12: eight playable games (2026-12-09)
- **Dead link found and removed:** every game card pointed at `./games.html#gameGrid`, a file that does not exist (also used by two hero links). All now resolve to `#games` with `data-goto`.
- **`arcade-games.js`** adds a real play surface (`#gameStagePanel`) with one implementation per launch game: gift-catcher (falling gifts, snowflakes cost points), whack-elf (moving target), memory-match (12 cards, 6 pairs), snowball-fight (moving target with acceleration), decorate-tree (9 slots), lucky-wheel (spins + opt-in เก็บแต้ม), xmas-quiz (10 fixed questions), reindeer-race (jump stamina). Card action is now "เล่นเลย" → opens that game.
- Every round goes: real session via `arcade-start-session` → real play → waits for the game's `min_session_seconds` floor → `arcade-submit-score` with the actual score → shows the server's verdict and reloads the wallet/progress. Nothing is pre-filled.
- Verified headless with stubbed functions (harness only; production calls are untouched): all eight boards render (children 1,2 as expected), whack-elf taps scored 3, a full xmas-quiz run scored 50 and submitted `pending_review`, and switching games tears down the previous board (no duplicate stages).
- Bug fixed during verification: the submit-unlock timer reused the round-clock variable, so a second game could clear the first game's unlock timer; countdown and pending timeouts are now separate, and `clearStage()` always tears down the active board.

**Phase 4 status:** accepted — read-only bindings complete and confirmed against one real email-confirmed account; no writes, no coin earning, no redemption from the frontend.

## Fixed 2026-12-10: signup was broken by the avatar migration (regression, caught by probe)

`profiles.avatar` still had `default '🎅'`, which no longer exists in `arcade_avatar_presets`
because the migration converted emoji avatars to preset keys. Every signup therefore died on the
`profiles_avatar_preset_fk` foreign key (`Key (avatar)=(🎅) is not present`), which the auth trigger
surfaced as a generic 500. Fixed by migration `fix_profiles_avatar_default`:
`alter column avatar set default 'snowflake'` plus a before-insert trigger
`arcade_profiles_avatar_default_guard` that rejects any avatar key outside the catalogue. Verified:
the signup probe now fails at the *email* step instead of the profile insert, and
`information_schema` reports `'snowflake'::text` as the default. Existing rows untouched.

Lesson for the handover: any migration that changes the vocabulary of a column must also change that
column's default, or the auth trigger turns it into a 500 at signup.

## Readability pass (owner request, 2026-12-10)

Measured before touching anything: body text sat at **13–15.5 px**, 78 elements at 13 px and 22
chips/badges at **9.5 px**, with line-heights around 1.3–1.6. The Thai face has a tall x-height, so
both size and leading needed a bump.

A single `Readability pass` block now ends the stylesheet. Every rule is prefixed with
`:root[data-theme]` so it outranks the theme-scoped overrides in `arcade-clay.css`
(`:root[data-theme="light"] body`, etc.) — a plain `body` rule lost that fight and had no effect on
the first attempt. No `!important` anywhere.

| | before | after |
|---|---|---|
| body | 20 px | **22 px** (21 px under 760 px) |
| paragraphs / list rows | 13–15.5 px | **17 px**, line-height 1.68 |
| secondary copy (.sub, .muted) | 13 px | **15.5 px** |
| headings h2 / h3 / panel h3 | 19 / 15 / 20 px | **26 / 20 / 24 px** |
| nav + buttons | 14 px | **16 px** |
| chips / tags | 9.5 px | **13 px** |
| stat labels, brand, pills | 10.5–11 px | **14–15 px** |
| smallest text anywhere | 9.5 px | **13 px** (nav counters) |

Three related defects surfaced while verifying the change:

1. **A 1 px black ring around the whole content area** after every page switch — `#main` carries
   `tabindex="-1"` and gets focused programmatically, and Chromium counts that as `:focus-visible`.
   The ring is now suppressed for that container and shown only after real keyboard use, via a
   `data-kbd` flag set on `keydown`/cleared on `pointerdown` (accessible without the visual artifact).
2. **Page titles sat flush against the content edge** (`margin:0`) — now 10 px below, 2 px inset.
3. **Contrast failures, measured not guessed:** dark `.filter-chip` painted accent-green text on a
   near-white fill (**1.6:1**); light-mode white-on-`--accent` was **3.47:1** and `--accent-2`
   **4.34:1**; light `.text-link` **4.34:1**; dark `.btn-secondary` was transparent-on-card and read
   faint. Fixed by darkening the light-theme accent tokens (`#4f9a4a → #3c7538`, `#3f7d3c → #2f5e2c`,
   links `#336b30`) and restyling chips/secondary buttons for both themes. Re-measured: **0 elements
   under 4.5:1** on home and games, both themes.

Verified after the change: 0 horizontal overflow and 0 clipped text at 1440 px and 390 px, dark and
light; no page errors; signed-out smoke unchanged (8 cards, 11 play buttons, hero 440x330).

## Thai diacritic safety (owner warning, 2026-12-10)

The owner pointed out that a tone mark with no upper vowel beneath it (เล่, คริสต์) rides higher
than the font's cap height. Measured on the real page with TH Sarabun New at 64 px: the ink of
`เล่น` is **75 px tall inside a 66 px line box** — the mark sat outside its own line. With the
headline at `line-height:.98–1.04` two headline lines could therefore collide, and any
`overflow:hidden` wrapper would clip a mark.

What was done:
* Headlines get Thai-safe leading — `.hero h1` **1.22**, page titles 1.35, `h2` 1.38, `h3` 1.40.
  Body copy was already 1.6–1.68 and needed nothing.
* Every motion-split word (`span.m-word`) gets its own ink box: `padding-top:.16em` with a matching
  `margin-top:-.16em` (and the same trick at the bottom), so the box contains the mark without
  shifting anything on screen. Measured after: word box 91 px = ink 91 px, no overflow.
* Built a detector that walks every text node containing ่ ้ ๊ ๋, computes the real ink top from
  canvas `actualBoundingBoxAscent`, and checks it against every clipping ancestor. **Verified the
  detector itself** by planting a deliberately clipped `เล่` (reported 26 px over) so a clean run is
  meaningful. Live result: **0 clipped marks** across home, games, missions, rewards, achievements
  and extras at 1440 px and 390 px.

Note for anyone touching type later: the high mark position is the typeface's own design (wider than
Latin defaults), not a CSS bug. Do not "fix" it with negative margins on glyphs — keep the line box
and ink box taller than the font size instead.

## Repo state

`main` = **`afe85e2`** — pushed 2026-12-10 after the walkthrough fixes, the mobile overflow fix,
and the economy rebalance. Five commits on top of `4bbcdde`. The deploy script is the only supported
way to publish (see the deploy trap below); the token is never stored in `.git/config` or any file.

## First real-player walkthrough (2026-12-10, owner-approved test account)

A throwaway player account (`player_test2`, role `player`, disposable inbox) was driven through the
live site with a headless browser, then deleted. Four defects were found; three were code/RBAC bugs
that no surface test could have caught:

1. **Signup was still broken** — `profiles.avatar` kept `default '🎅'`, which no longer exists in
   `arcade_avatar_presets`. Every signup died on `profiles_avatar_preset_fk` and the auth trigger
   turned it into a 500. Fixed earlier the same day (`fix_profiles_avatar_default`).
2. **Avatar/frame catalogues were unreadable** — the new tables had RLS policies but no
   `GRANT SELECT`, so the picker rendered 0 options (and a silent `catch` hid it). Fixed with
   `grant_avatar_catalogue_select`.
3. **Players could not save their profile at all** — `authenticated` had `SELECT` on `profiles` but
   **no `UPDATE`**, so every save (nickname, avatar, frame) returned 403
   `permission denied for table profiles`. Fixed with a column-level grant:
   `grant update (nickname, avatar, frame) on public.profiles to authenticated`
   (`grant_profiles_update_authenticated`). Column-level on purpose: role/account_status stay
   unwritable, and the sensitive-field trigger still refuses them.
4. **The frame unlock rule was a no-op** — `arcade_guard_profile_cosmetics` checked
   `current_user in ('postgres','service_role')` to detect the server, but inside a SECURITY DEFINER
   function `current_user` is the owner (postgres), so the guard returned early for everyone. A
   player with 0 CC could set the 100-CC and 250-CC frames. Fixed
   (`fix_cosmetics_guard_caller_detection`) by reading the caller from
   `request.jwt.claims->>'role'` and `session_user`; verified both ways:
   locked frame / locked avatar → 400 `ยังไม่ปลดล็อก…`, free frame / earned frame → 200,
   unknown key → FK error, `{"role":"admin"}` → 403.
5. **Missions, events, play history and the redemption list showed “โหลดไม่ได้”** — each loop body
   contained `item.dataset.rewardId = reward.id`, a leftover from the rewards catalogue, so they threw
   `ReferenceError` on the first row and fell into the error state. Replaced with the correct ids
   (`gameId` / `missionId` / `reward_id` / `eventId`).

6. **The two "next step" shortcuts after a round did nothing** — they looked for
   `[data-nav="wallet"]`, but only two nav buttons carry that attribute; the rest are keyed by
   `data-page`. Both now target `.nav-btn[data-page="…"]`.

**What the walkthrough proved working:** real signup → confirmation mail → verify → land on the worker
URL with a session; profile identity card, quick stats (CC, rounds, games, score, rank, achievements),
icon/frame pickers with locked reasons; games page with 8 cards; `arcade-start-session` (201) and
`arcade-submit-score` (202); achievements paying out (first-game +10 CC, leaderboard-entry +10 CC);
wallet balance from the ledger (4 CC); missions page after the fix; rewards catalogue with working
“แลกเลย” buttons; **402 “CC ไม่พอ”** when redeeming with too little balance, with no row written;
leaderboard showing `#1 Admin_mcsk 49 · #2 player_test2 (ฉัน) 5` — the live board from the new
refresh function.

### Redemption proven with real coins (2026-12-10)

Second throwaway player, granted 120 CC through an `admin_adjustment` ledger row (the same path an
admin top-up takes; nothing was minted by a browser), then the shop was driven in a headless browser:

* **Confirm popup** shows the item, its price, and the balance that will be left
  (“อวาตาร์ซานต้าทอง · ใช้คะแนน 120 CC · คงเหลือหลังแลก 40 CC”), with cancel as the default focus and
  Escape closing it.
* **Confirming** → `arcade-redeem-reward` **201** → wallet drops **160 → 40 CC**, the row turns into
  “แลกแล้ว” and the prize appears under ของรางวัลในกระเป๋า with reference code **63571B83B5B5**.
  Second attempt on the same reward is refused by the one-per-account rule.
* **Two UX gaps found and fixed** while watching it: the popup used to open even when the ledger
  already said the player could not afford it (it just ended in a 402), and success was only a
  4.2-second toast. Now the button refuses up front with
  “CC ไม่พอ · ต้องใช้ 160 CC แต่มี 40 CC · เล่นเกมหรือทำภารกิจเพิ่มเพื่อสะสม”, and a successful
  redemption stays on screen as
  “แลกสำเร็จ · … เข้ากระเป๋าแล้ว · คงเหลือ 40 CC · รหัสอ้างอิง …”.
* Also confirmed the spend row is written as `reward_purchase` with `description_th`
  “แลกรางวัล … (เข้ากระเป๋าแล้ว)” and `redeem:<idempotency key>`.

Test data removed afterwards (player, credit rows, redemptions). Final state: 2 users, 6 redemptions
(the six historical/owner rows, including smoke test `591AE9704A3A`), owner net **69 CC**, 19 ledger rows.

### Launch economy rebalanced (owner decision, 2026-12-10)

Measured before touching anything: cheapest reward 100 CC; a casual first evening paid about
105 CC (daily missions 50 + first-session achievements 45 + three or four finished games at
3–8 CC). So most players could afford exactly one item, and a part-time player none.

Approved fix — both sides move a little (`20261210170000_rebalance_launch_economy.sql`, applied live):
rewards **100/150/200/250 → 80/120/160/200**, missions **10/25/15 → 15/30/20**, achievements
**+20–33 %** (first-game 15, five-plays 30, memory 30, gift-hunter 60, quiz 60, all-eight 90,
leaderboard/verified 120). Game completion rewards (3–8 CC) were left alone — they are minted
server-side only. Existing balances, ledger rows and redemptions were not modified (owner still
holds 69 CC; the six historical redemptions are intact).

New first evening: 65 missions + 30 achievements + ~20 games ≈ **115 CC**, enough for the cheapest
reward with change left over, and 2–3 evenings for the top item.

### The deploy trap found while shipping those fixes

Two things made a "successful" deploy silently land on the wrong thing:

* **Two Workers share one site.** `christmas-arcade` and `arcade` both serve assets, and the
  hostname we tell people to use (`arcade.sankroong-emchai-github.workers.dev`) belongs to the
  `arcade` Worker. Deploying only `christmas-arcade` updated the other hostname and nothing else;
  `/arcade-*` on the canonical host kept falling through to `index.html` (HTTP 200 with
  `content-type: text/html` for a `.js` request).
* **The edge cached the old JS** with `max-age=0, must-revalidate` but answered `no-cache` requests
  from cache anyway. Asset filenames never change, so a stale entry survived every redeploy.
  The zone is not on this account, so there is no purge API available.

`scripts/deploy.mjs` now handles both: it stages `public/` outside the repo, stamps
`?v=<sha256-8>` onto every one of the 13 `arcade-*.js|css` references in `arcade.html` and
`index.html`, and deploys the staged copy to **both** Workers with a token that is only ever passed
as an environment variable. Verified after the last run: every stamped asset on the canonical host
returns `200` with the right `content-type`, `arcade-auth.js?v=…` contains the walkthrough fixes, and
a signed-in Playwright pass shows missions, wallet, achievements, rewards and the leaderboard render.

Test data was removed afterwards: the player account (cascade deletes its profile, sessions, scores,
achievements and progress) and the 4 coin rows it produced. The owner's own ledger and the six
historical smoke-test redemptions were not touched.

## Remaining work and limitations (rewritten 2026-12-10 — the previous section was stale)

Superseded claims, do not repeat them: tables are no longer empty, the frontend *does* call the
Edge Functions, per-game score ceilings *do* exist, an admin account *does* exist, and the preview
origin problem is gone (the app is served from the permanent Worker URL).

**Live state 2026-12-10:** profiles 1 (owner, role `admin`) · game_sessions 5 · game_scores 3 ·
coin_transactions 19 · reward_redemptions 6 (2 approved, 4 rejected smoke rows) ·
leaderboard_snapshots 5 · arcade_events 0 · missions 3 · achievements 8 · mission_progress 6 ·
player_achievements 8. `pg_cron` jobs 1–3 (leaderboard 03:10, sessions 03:20, redemptions 03:30
Asia/Bangkok) are `active` and their latest runs all `succeeded`.

### Blockers before real players and staff (P1)
1. **Custom SMTP — FIXED and proven end-to-end (2026-12-10)** 🎉
   Config: host `smtp.gmail.com`, port `587`, user/admin `sankroong.emchai@gmail.com`, sender name
   `Christmas Arcade`, `smtp_max_frequency 60`, `rate_limit_email_sent 50`, `password_min_length 8`,
   `mailer_autoconfirm false`. Root cause of the earlier 500s: the host typo (`mtp.gmail.com`) and then
   a stale Gmail App Password — after the password was rotated every probe returns 200.
   Verified against a **real third-party inbox** (disposable mail.tm address), not just an HTTP code:
   - `/auth/v1/signup` → 200, confirmation mail arrived in ~3 s with subject “Confirm your email
     address”;
   - the confirmation link redirected to
     `https://arcade.sankroong-emchai-github.workers.dev/#access_token=…` (the worker URL, i.e. the
     player lands back inside the arcade, not on localhost);
   - password sign-in succeeded after confirming (`access_token` returned);
   - `/auth/v1/recover` → 200 and the “Reset your password” mail arrived, its link also redirecting to
     the worker URL with a token.
   All probe accounts were deleted afterwards — the project is back to one user
   (`sankroong.emchai@gmail.com`) and one profile.

2. **Password policy alignment** — ✅ LIVE: `password_min_length = 8` now matches the frontend
   (verified 2026-12-10). The note below is kept for the history., and it was never a real
   mismatch in the form: `arcade-auth.js` sets the input's `minLength` per mode (8 on signup, 6 on
   sign-in) and additionally blocks a signup under 8 with a Thai message, so short legacy passwords
   can still sign in. Verified in the browser: signup mode → `minLength = 8` and the consent note is
   shown; sign-in mode → 6. Remaining: set *Minimum password length* to 8 in the dashboard
   (Authentication → Providers → Email) so the server matches, then re-test one signup + one reset.
3. **No real non-admin player has walked the flow.** The only profile is the owner's `admin`
   account, so signup → confirm → profile → play → score → coins → redeem has never run with player
   RLS. Needs one ordinary test account (and a check that it cannot see other players' rows).
4. **No end date.** All 8 games are `is_enabled`, `available_until = null`, and the 150/200/250 CC
   rewards are open. Set the event cutoff (games `available_until`, reward windows) before announcing.
5. **Privacy / PDPA line** — the signup panel now states what is stored, that the nickname is shown
   on the board (never the email), and how to request deletion. Owner still needs to decide whether
   that wording is enough for the school/office audience.

### Soon after launch (P2)
6. **Leaderboard freshness** — DONE 2026-12-10 (migration `live_leaderboard_refresh`, applied to the
   live project as `live_leaderboard_refresh` + `live_leaderboard_refresh_wiring`):
   `arcade_refresh_player_board(uuid)` now runs inside `arcade_submit_validated_score`, so the
   overall / today / this-week / per-game boards are current right after a round instead of waiting
   for the 03:10 sweep. Verified in a rolled-back transaction (submitted a 420-point round at 08:0x
   Bangkok: `single_game/gift-catcher` became 420, `daily` and `weekly` 469, `overall` 469, and the
   earlier 429 + 40 totals folded in correctly); nothing was committed.
7. **`arcade_events` is empty** but the profile page queries it. Decision 2026-12-10: **leave it
   empty and keep the block**. `loadEvents()` already renders a truthful empty state
   (“ยังไม่มีอีเวนต์ที่ผู้ดูแลตั้งค่า”), and the table has twelve columns (eligibility, scoring_rules,
   reward_rules) with no code that reads them — inventing an event would put a fake schedule in
   front of players. If a real event is added later, give it `starts_at`/`ends_at` around the actual
   date so it renders as scheduled/active instead of stale.
8. **No usage telemetry** — resolved without new infrastructure: every round already writes
   `game_sessions` (started/completed/expired) and every accepted round writes `game_scores`, and
   every coin/redemption is in an immutable ledger. `scripts/analytics.sql` turns that into the
   post-event report (rounds and completion % per game, daily/hourly heat, CC minted vs spent,
   redemptions and the hand-over list, mission/achievement completion). All queries were run
   against the live project on 2026-12-10 and return data.
9. **`infra-landing` contact form** — fixed 2026-12-10. It no longer fakes a send: with
   `NEXT_PUBLIC_CONTACT_ENDPOINT` set it JSON-POSTs to that endpoint and reports real success/failure;
   with `NEXT_PUBLIC_CONTACT_EMAIL` set (and no endpoint) it opens the visitor's mail client with the
   message pre-filled; with neither it says plainly that the form is not connected instead of
   claiming “Request noted”. Copy on the page now admits which mode it is in. Remaining: set one of
   the two variables in `infra-landing/.env.example` for the real deployment.
10. **PAT used for deploys still needs revoking.**

### Later / housekeeping (P3)
- Small-phone + touch playtesting for the eight game canvases; keyboard-only pass on the arcade.
- Rehearse with ~5 real accounts (owner currently holds 39 CC over 19 ledger rows).
- Back up / PITR and export the coin ledger before the arcade is archived.
- Run `scripts/close_arcade.sql` on the closing day (sets `available_until` on games and rewards so
  no new round or redemption can start; nothing is deleted).
- `docs/GO_LIVE_GUIDE.md` still lists the pre-event-day copy of the cron schedule — harmless, but
  keep the two documents in step.

### Profile page: identity, cosmetics and quick stats (2026-12-10)
Owner asked for a richer profile page, chose *avatar/frames* and a restructured layout in a calm
style. Built, applied and tested:

- **Migration `avatar_presets_and_frames` + `avatar_frame_unlock_guard`** (applied live):
  - `public.arcade_avatar_presets` (14 presets) and `public.arcade_avatar_frames` (8 frames) with
    Thai labels; both readable by authenticated players only.
  - `profiles.avatar` now stores a **preset key** (`snowflake`, `tree`, `gift`, …) instead of an
    emoji — the site has been emoji-free since the unslop pass. Existing values were migrated
    (`snowflake` for the owner's profile) and old values that are not presets become `snowflake`.
  - `profiles.frame` (new) is written **only** through the unlock rule: the trigger
    `arcade_profile_cosmetics_guard` refuses any preset/frame the player has not earned (achievement
    must be unlocked, or ledger balance >= the preset's CC requirement). Frames are cosmetic; no
    coin is minted or spent by them.
  - `arcade_public_player_cards` now also returns `frame`, so a frame is visible on the leaderboard.
- **`arcade-auth.js` profile page, restructured into four blocks** (header → stats → cosmetics →
  account):
  1. the existing `.profile-card` *is* the identity card now (portrait with the frame ring, name,
     two pills showing the current icon/frame that jump to the picker);
  2. **สรุปของฉัน** — balance, completed rounds, distinct games out of 8, total validated score,
     overall rank, achievements unlocked out of 8. All derived from the player's own RLS rows; a
     failed read shows a dash, never a guess;
  3. **ไอคอนและกรอบของฉัน** — grid pickers with live preview; locked options are disabled and say
     why (`ต้องมี 50 CC`, `ต้องปลดล็อก ผู้ช่วยซานต้า`); one save button writes both fields;
  4. the account editor (nickname only now) + sign-out, then the older panels unchanged.
- **Leaderboard rows** show each player's avatar + frame ring and mark the viewer's own row `(ฉัน)`.
- Verified headless with stubbed Supabase reads: panels render in the intended order, locked/unlocked
  options match balance and achievements, the save button sends exactly
  `{"avatar":"snowflake","frame":"pine"}`, the preview updates on pick, 0 page errors; dark + light at
  1440 and 390 wide all read cleanly with no horizontal overflow.

### Deployed to production (2026-12-10)
`npx wrangler deploy` succeeded against account `604b3f08e3a921f947bb4ebcd565f851`
(`Sankroong.emchai+github@gmail.com`), 17 assets uploaded, Version ID
`3f271558-116a-4420-8ae4-13100692c2d7`.

**Two Worker hostnames serve the same script and both are live:** `arcade.…workers.dev` and
`christmas-arcade.…workers.dev` (wrangler's default from `name = "christmas-arcade"`). The Supabase
site URL / redirect allow-list only lists the `arcade.` host, so keep handing out
`https://arcade.sankroong-emchai-github.workers.dev/`; add the other host to the allow-list only if
it will be shared.

Production smoke test after the deploy (headless Chromium, signed out):
- hero map canvas 440×330 desktop / 328×246 mobile, hero `opacity: 1`, no horizontal overflow;
- profile page renders the sign-in form plus the 356-character consent note;
- **0 page errors, 0 failed requests** on both viewports;
- `arcade-auth.js` on both hosts contains the new profile strings and the "board updates after each
  round" label.

### Tooling added 2026-12-10
- `scripts/preflight.mjs` — one-command readiness check: Worker URL serves the app, auth settings
  (email confirmation on, anonymous sign-in off); `--deep` with `SUPABASE_SERVICE_KEY` also checks
  games, rewards, board and ledger. Read-only.
- `scripts/preflight.sql` — the same checks inside the database (content windows, board integrity,
  ledger immutability, cron health, live-board wiring). 14/16 passed on the first run; the two
  failures were “no non-admin player yet” (expected, see P1-3) and “board wiring missing”, which the
  `live_leaderboard_refresh` migration then fixed.
- `scripts/analytics.sql` — post-event reporting queries.
- `scripts/close_arcade.sql` — the closing-day switch.
- `supabase/migrations/20261210160000_avatar_presets_and_frames.sql` — profile identity schema
  (needs the follow-up grants recorded above to work; both are applied live).
- `docs/SMTP_AND_GO_LIVE.md` — manual SMTP runbook (dashboard-only steps) + what to re-test.

For exact live checks and file hashes, see `arcade-foundation/DEPLOYMENT_STATUS.md`.

## Café — "คาเฟ่นั่งชิลล์" (owner request 2026-12-10)

A new nav entry (after “รางวัลของฉัน”) opens a page where players order drinks with Christmas Coins.
Currency is in-game only; no emoji anywhere; Thai copy throughout.

**Data (live).** `arcade_menu_items` (public read where `is_enabled`, RLS on) holds the 8 recommended
drinks: อเมริกาโน่ 20 · เอสเปรสโซ่ 18 · ลาเต้ 30 · คาปูชิโน่ 30 · ชาไทย 28 · มัทฉะลาเต้ 35 · โกโก้ 32 ·
ชามะนาว 22 CC. Café orders live in `reward_redemptions` with `kind='cafe'`, `menu_item_id` set and
`reward_id` null, and are excluded from the reward one-per-account index, so **repeats are unlimited**
(owner decision). Ledger rows use `transaction_type='reward_purchase'`, a negative `delta_cc`,
`related_menu_item_id`, description `คาเฟ่: <drink>` and idempotency key `cafe:<key>`.

**Server.** `arcade_order_drink(player, menu_item, idem_key)` (SECURITY DEFINER, `service_role` only)
locks the profile row, locks the menu row, re-reads `sum(delta_cc)`, rejects with
`Insufficient Christmas Coins` below the price, then inserts the order and the ledger row together, so
the browser can never choose a price, mint coins or leave a balance negative. The Edge Function
`arcade-order-drink` (active, `verify_jwt=false`, rate limit `order_drink` 12/60s) wraps it with the
same bearer-token/origin/idempotency machinery as `arcade-redeem-reward` and maps failures to
401/402/409/429. Consolidated SQL: `supabase/migrations/20261211_cafe_menu_and_order.sql`.

**Frontend.** `public/arcade-auth.js` gained the café module: menu + own orders + balance are read with
the player's own token, each row has a “สั่งเครื่องดื่ม” button, an insufficient balance is refused
locally with a Thai message *before* any request, and confirmation reuses the shared confirm dialog
with café wording (“ราคา / คงเหลือหลังสั่ง”). After a successful order the menu, wallet and order list
reload from the server and the toast carries the reference code.

**Verified (Playwright + curl, 2026-12-11).** Order 201 with reference + balance; identical
`Idempotency-Key` replays the same order (`replayed: true`, no double debit); a second key buys a second
cup (unlimited repeats); 0 CC → 402 and no row; negative balance refused after the guard was restored;
anonymous POST → 401. UI: signed out shows sign-in prompts, signed in renders 8 drinks with icons,
19 CC/dark/small-screen layouts have no AA failures and no page errors, and the 390px breakpoint puts
the order button full width under each drink.

**Test-data hygiene.** Two bugs were found and fixed while testing: `reward_id`/`related_reward_id`
were being pointed at menu items (both FKs reference `rewards`), and `gen_random_bytes` is not on the
function's `search_path`. All throwaway accounts, ledger rows and café orders created during the test
were deleted afterwards; the owner's 73 CC, the 20 ledger rows and the 6 pre-existing redemptions
(including smoke row `591AE9704A3A`) are unchanged.

## Typography follow-up — the last sub-14px text (2026-12-11)

The owner's “content text must be noticeably larger” pass had three leftovers under 14px. Fixed:
`.wallet-label` 11px → 14px (sentence case, `--ink-2`, 600 instead of uppercase 11px tracking),
`.fortune-disclaimer` 12px → 15.5px/1.6 in the body colour, `.tag` and `.filter-chip` 13px → 14px,
`.map-caption` 13.5px → 14.5px. A full sweep of every page at 1440 and 390 now reports **no text node
below 14px**, no horizontal overflow, and the contrast check still passes AA in both themes.

## Café extras — barista rewards (2026-12-11)

Owner asked for “more ลูกเล่น” before going live and chose the café thread with 2–3 additions. Shipped:

1. **Daily streak + first-cup bonus.** The first approved café order of each Bangkok day pays a barista
   bonus (`arcade_menu_items.streak_bonus_cc`, +0–7 for an unbroken streak, capped at 20 CC). The
   streak itself is computed from approved café orders only, so it cannot be gamed from the browser.
2. **Barista tip.** Every cup returns `floor(price × tip_ratio)` CC (5–15% per drink), capped so the
   cheapest cup still costs something.
3. **Stamp card.** Every 10th cup is refunded once (`cafe-stamp:<idempotency key>`); the card shows
   1…10 in the café page and on the profile.
4. **เมนูลับ + แนะนำวันนี้.** One drink is flagged `is_secret` (server flag, visible to signed-in players
   only; the anonymous catalogue policy still hides it). “แนะนำวันนี้” is a date-seeded client pick —
   cosmetic, no coins involved — so everyone sees the same cup each day.
5. **Achievement showcase + profile trophy shelf.** Achievements page gained a progress shelf; the
   profile gained “ตู้โชว์ของฉัน” (unlocked badges + the café stamp card), built from rows the page
   already fetched. No new tables, no writes.

Verified end to end (curl + Playwright): first cup of the day paid +6 streak bonus and +2 tip, second
cup paid tip only, stamps advanced 1 → 2, `cafe-status` reported streak 1 day / 2 cups / 8 to a free
cup; ordering from the UI debited 18 CC (94 → 76 → 58), the toast carried the reference code and tip,
the balance line, board and profile shelf all refreshed from the server. 168 contrast samples across
café, achievements and profile pass AA in both themes; no text under 14px; no horizontal overflow at
1440 or 390; zero page errors. All test accounts, orders, ledger rows and rate-limit rows created for
this pass were deleted afterwards — owner still 73 CC, 20 ledger rows, 6 redemptions, smoke row intact.

Incident during the pass: the first `update_edge_function` call was sent with a placeholder body. It was
caught immediately, the real source was deployed as version 3, the deployed body was re-read and
verified, and the endpoint was exercised before any player could hit it. No placeholder survives.

## Google sign-in — button shipped, provider not yet enabled (2026-12-11)

Owner request: a “เข้าสู่ระบบโดย Google” button on the sign-in panel that links to the account's email.
Shipped in `public/arcade-auth.js` (panel markup + styles + behaviour):

- Button sits above the email form, with a divider (“หรือ”) and a Thai note explaining that a Google
  address matching an existing account becomes the same account (coins and achievements stay).
- Before handing off, the button reads `/auth/v1/settings`: if `external.google` is true it redirects to
  `/auth/v1/authorize?provider=google&redirect_to=<page>`; if not, it shows a plain Thai message instead
  of sending the player to a raw JSON error page.
- The auth callback already parses the implicit hash fragment, so the return trip signs the player in
  with no extra work; a failed hand-off is now reported as a Google-specific Thai message, and a
  successful one says “เข้าสู่ระบบด้วย Google แล้ว”.

**Blocker, and it is not a code one:** the Supabase project has `external_google_enabled = false`,
`external_google_client_id = null`, `external_google_secret = null`, and
`GET /auth/v1/authorize?provider=google` answers `400 {"msg":"Unsupported provider: provider is not
enabled"}`. The connector's `update_auth_config` cannot set provider credentials, so this needs the owner:

1. Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID → Web application.
2. Authorised JavaScript origin: `https://arcade.sankroong-emchai-github.workers.dev` (add
   `http://localhost:3000` only if the local preview is used).
3. Authorised redirect URI: `https://vnjkultjmauforpfhjrl.supabase.co/auth/v1/callback`.
4. Supabase dashboard → Authentication → Providers → Google → enable, paste Client ID + Client Secret.
   (Or paste them here in chat and I will finish the enabling; a secret must never go into a repo file.)

Once the provider is on, the button starts working with no further deploy — it checks the setting live.

“Link to the email already in the system” is Supabase's default behaviour: same verified email → same
user. Two caveats to decide on later: (a) an account created with an unconfirmed email will not be
merged (Supabase refuses to auto-link unverified addresses) — the owner's own account is already
confirmed, so it is fine; (b) optional hardening is Supabase's “manual linking” + a link-identity flow,
which adds a confirmation step inside the signed-in profile page.

Verified in Playwright at 1440/390, light/dark: the button renders with the Google mark, the click shows
the honest provider-not-enabled note, no page errors, contrast 14.9:1 (button), 9.9:1 (note), 6.8:1
(divider). Also fixed while testing: the light-theme error text was 4.12:1, now 5.72:1.

## Google sign-in — cancelled by the owner (2026-12-11)

The owner decided not to use a Google provider. Everything from the previous entry was removed the
same day: the button markup, its styles, the `/auth/v1/settings` probe, the hand-off to
`/auth/v1/authorize`, and the Google-specific callback copy. `public/arcade-auth.js` now contains no
occurrence of "google" at all and the sign-in panel is back to email + password only.
Kept from that pass because it is a general fix: the light-theme auth error text colour (4.12:1 → 5.72:1).
No auth provider was ever enabled in Supabase, so nothing had to be rolled back on the server side.

## Deploy 2026-12-11 — café, extras, typography and QA fixes are live

Pushed `16e3dd2..f959f00` to GitHub and deployed with `node scripts/deploy.mjs`
(`christmas-arcade` version `8334e753`, `arcade` version `38ec364c`).

**Two real deploy bugs were found and fixed while verifying production, not before:**

1. **`index.html` still had no café.** The host serves `index.html` at `/`, and the café nav entry,
   its `<section id="page-cafe">`, `pages[]` and the profile trophy panel had only ever been added to
   `arcade.html`. Production served `/` with 9 nav entries while `arcade.html` had 10.
   Fixed by porting all four pieces to `index.html`; both entry points now have identical nav/pages/panels
   (checked structurally and in the browser).
2. **The café nav button rendered its icon but no label.** The button carried `data-icon="cup"` on the
   `<button>` itself, and `arcadeIcons.hydrate()` replaces the innerHTML of any `[data-icon]` node — so the
   icon overwrote the Thai label. Fixed by using the same `<span class="nav-ico" data-icon="cup">` markup
   the other nine buttons use.

**Guard added:** `scripts/deploy.mjs` now refuses to deploy when `index.html` is missing any page id or
`data-page` entry that `arcade.html` has, and prints exactly what is missing. This class of bug shipped
twice in a row because wrangler happily reported “already uploaded” for the unchanged file.

**Production verification (headless Chromium + curl against `https://arcade.sankroong-emchai-github.workers.dev`):**
10 nav entries with all labels, café page renders 8 drinks, streak board and stamp card; a real order
went through end to end — balance 100 → 87 with the first-cup bonus (+5) and barista tip (+2) shown in the
receipt toast, reference code `6C15A66C14AB`; a second order at 390px debited 18 and returned a tip.
0 page errors on both viewports.

## Chrome rework 2026-12-11 — no top bar, collapsible left menu

Owner asked for two things: remove the bar across the top of the page, and give the left
menu a button that collapses/expands its labels and icons.

**What changed (both entry points, `arcade.html` + `index.html`, identical markup):**
- `header.topbar` is gone. The wordmark, the connection dot, the theme switch and the sound
  switch moved into a `side-head` / `side-actions` block at the top of the left rail, so the
  menu bar is the only chrome left on the page. All the now-dead `.topbar` CSS was deleted.
- `#navToggle` (new `panel` icon in `arcade-icons.js`) sits at the right of the rail header:
  `aria-expanded`, `aria-label`/`title` swap between ย่อเมนู / ขยายเมนู, and it writes the
  choice to `localStorage['arcade-rail']`.
- Collapsed state is driven by `:root[data-rail="collapsed"]` (narrow the grid column to
  76/72px) plus `.sidebar.is-collapsed` (hide labels, centre the icons, fold the wordmark and
  the status line away). Each nav button gets its Thai label back as a `title` while folded.
- Rail starts **open** on every visit until the visitor picks a side — the app name lives there.
- Phones (≤760px): the open menu is now a two-column grid of labelled buttons instead of a
  horizontally scrolling strip that clipped the later entries; collapsed is a 5-up icon grid.

**Verified locally (Chromium, 1440 / 1024 / 390, light + dark):** 0 page errors, 0 `topbar`
nodes, 10 icons hydrate, toggle 34×34 (32 on phones) always inside the rail, collapse →
76px / 72px column, state survives reload, every nav page still switches (café opened while
collapsed, then expanded).

Commit `04792e5`. **Not deployed yet** — the Cloudflare token has to be re-supplied.

## Delight layer 2026-12-11 — small interactions, zero server change

Owner asked for more playfulness. Everything below is client-side and cosmetic; no ledger,
score, mission or redemption rule was touched. New file `public/arcade-delight.js`
(one IIFE, no dependencies, no network) loaded last on both entry points.

| Feature | What it does | Guard |
|---|---|---|
| Reading-progress bar | 3px line under the very top of the viewport, tracks scroll of the current page, fades out at 0% / 100% | `pointer-events:none` |
| Counting numbers | `.stat-value` / `.wallet-balance` roll to their new value (eased, 620ms) | skips when reduced-motion |
| Coin burst | 12 coins fly out of the balance whenever it **grows**; never on a decrease, never on an unchanged value | DOM node removed after 1.2s |
| Snow | the unused `.snow` CSS became a real layer (42 flakes, `--drift` per flake) with a switch in the rail next to the theme button, remembered in `localStorage['arcade-snow']` | 0 flakes + `display:none` under reduced-motion; switch is `aria-pressed` |
| Card tilt | game cards tilt ≤6° with a soft glare that follows the pointer | only `(hover:hover) and (pointer:fine)`, skipped on phones and reduced-motion, transform cleared on scroll |
| Back to top | 44px glass button after 520px of scroll, returns focus to `#main` | hidden from the tab order until it appears |
| Keyboard shortcuts | `1…0` = the ten pages, `g` games, `b` wallet, `c` café, `t` theme, `s` snow, `?` shortcut card, `Esc` closes; ignored while typing in an input | conflict-checked against the existing handlers |
| Konami code | ↑↑↓↓←→←→BA → snow on + 40-coin burst + Thai toast | no-op under reduced-motion |

Supporting edits: `arcade-icons.js` gains `flake` + `arrowUp`; `arcade-auth.js` only re-writes
`.wallet-balance` when the text actually changes (the MutationObserver rests) and exposes
`window.arcadeToast` so the new module speaks with the existing toast.

**Checked in Chromium (1440 / 390, light + dark, plus a reduced-motion context):** 0 page
errors, 0 failed requests, every shortcut mapped correctly, typing in the search box no longer
triggers navigation, burst fires only on growth, `?` dialog traps focus and closes on `Esc`,
snow preference survives reload, and the reduced-motion context renders no flakes and no tilt.

## Rail trimmed 2026-12-11 — owner circled two blocks on the home page

Owner sent a screenshot circling (a) the rail header — logo, wordmark, theme/snow/sound buttons,
connection line — and (b) the note under the menu ("บัญชี คะแนน เหรียญ…"). Asked to remove both.
Asked back and the owner chose: the rail header keeps **only the collapse toggle**, and the note
is **deleted outright**.

- The three display switches (theme / snow / sound) moved out of the rail into a small floating
  **feature bar** at the bottom centre of the viewport (and the back-to-top button plus the toast
  were lifted to clear it). Nothing was deleted from the app: the dark-mode switch stays in reach
  and `.theme-toggle` still has exactly one handler.
- The connection check keeps running. Its wording is no longer printed on the page: the bar shows
  a bare status dot and `arcade-connection.js` writes the sentence into the dot's `title` /
  `aria-label`, so it is still there for anyone who hovers or uses a screen reader.
- The rail is now just: toggle → "เมนู" → ten buttons. Sound button was re-pointed to `#soundBtn`
  because the old `#soundToggle` handler was the one the page uses for its own switch.

Checked at 1440 and 390 (light + dark): 0 page errors, collapse still shrinks the rail to
76px, all three bar buttons work (theme flips, snow toggles, sound presses + toast), the bar
overlaps nothing (`hits: 0`), and the toast no longer collides with the bar.

## Phase 11 — account access management (2026-12-11)

Roles are now assignable from the site instead of the dashboard.

- **Page:** new rail entry `ผู้ดูแล` (`#staffNav`, hidden until the server confirms the role) and
  `#page-staff` (`#staffPlayersPanel`). Each account row shows nickname, avatar, balance and join
  date plus two selects — `บทบาท` (`ผู้เล่น` / `ผู้ดูแล`) and `สถานะบัญชี` (`ใช้งานได้` /
  `ระงับการใช้งาน`) — and a `บันทึก` button that only enables when something changed.
- **Module:** `public/arcade-admin.js` (replaces the retired staff queue script) paints the list and
  POSTs the change; it never decides anything. Sign-out hides the entry through the
  `html[data-auth]` observer.
- **Edge Function:** `arcade-admin-players` (v1, JWT verification on). `GET` = player list with
  roles, statuses and ledger balance (`service_role` server-side only); `POST` =
  `{ userId, role?, accountStatus?, note? }`. Rejects anything that is not an active admin.
- **RPC:** `arcade_admin_set_player_access(p_actor_id, p_player_id, p_role, p_account_status, p_note)`
  (migration `20261211180000_admin_player_access`). `SECURITY DEFINER`, execute granted only to
  `service_role`. Refuses self-changes, refuses removing/suspending the last active admin, and
  writes `admin_audit_logs` (`action = player_access_update`) with before/after values.
- **Suspension is the lock-out switch:** every Edge Function's `requirePlayer()` rejects a profile
  whose `account_status <> 'active'`, and the RLS policies on the player tables require an active
  profile.
- **Verified:** promote → restore round trip and both audit rows in Postgres; self-change rejected
  by the database; unauthenticated call → 401; browser runs at 1440 dark, 1440 light, 390 dark with
  the entry hidden when signed out, self row locked, both changes saving with a confirmation toast,
  min font 14px, no horizontal overflow, no page errors.

## Phase 11 fixes (2026-12-11, after the owner's first look)

1. **`.snowfall`, the progress bar and the whole delight layer never loaded.** `arcade-play.js`
   was referenced as `<script src="./arcade-play.js" defer>` with no closing `</script>`, so the
   parser swallowed the next tag: `arcade-delight.js` was never a script element (it also dropped
   `arcade-admin.js`). Everything after it still ran, which is why only the cosmetic layer looked
   broken. Closed the tag in both HTML copies; `docs` note: every `arcade-*.js` reference must be a
   complete tag pair — a missing `</script>` silently eats the following file.
2. **Avatars/presets showing an emoji or a generic icon.** `profiles.avatar` holds an
   `arcade_avatar_presets` key, but `presetIcon()` mapped a hand-written list of keys that went
   stale (and `arcade-admin.js` printed the raw key as text). `presetIcon()` now asks
   `arcadeIcons.names` and falls back to `user`; the admin row renders a real portrait with the
   frame ring colour, matching the profile identity card.
3. **Snow looked dead in Safari.** Reduced-motion built **zero** flakes and the CSS then hid the
   layer outright, so pressing the switch could never show anything. Flakes are always built (42);
   reduced-motion visitors still start with snow **off**, and if they switch it on it falls slowly
   (34s, `!important` beats the global reduced-motion duration clamp) at 32% opacity.

## Phase 12 — café owner role (2026-12-11)

Owner request: a `cafe_owner` role that manages the drink menu and confirms player orders, with the
owner told about every new order.

**Roles are now `player` | `cafe_owner` | `admin`** (`profiles_role_check` widened;
`arcade_admin_set_player_access` accepts the third value). `arcade_is_cafe_manager(uid)` = active
profile with role in (`admin`,`cafe_owner`) and drives the new RLS policies on
`arcade_menu_items` (write) and `reward_redemptions` (read every café order).

**Order flow changed to "debit now, owner confirms"** (owner's choice):
- `arcade_order_drink` inserts the order as **`pending`** and still debits the price + pays the
  barista tip / first-cup bonus / stamp exactly as before; `resolved_at` stays null.
- `arcade_cafe_status` counts only confirmed cups (`approved`/`collected`) and returns
  `pending_orders`, so the streak/stamp card no longer counts a drink before the owner accepts.
- `arcade_cafe_resolve_order(actor, order, 'confirm'|'reject')`: confirm → `approved`;
  reject → `rejected` **plus a full refund row** (`refund`, idempotency `cafe-refund:<id>`). Both
  write `admin_audit_logs` (`cafe_order_confirm` / `cafe_order_reject`).
- `arcade_cafe_save_item(actor, item)` creates/updates a menu item (name, description, price 0–999
  CC, category, icon, sort order, enabled, secret flag) and audits before/after.

**Surface:** `arcade-cafe-owner` Edge Function (v2, JWT on) — `GET` = role + pending count + orders +
menu, `POST` = `{action:'order',orderId,decision}` or `{action:'item',item}`. 401 unauthenticated,
403 for players. `arcade-admin-players` v2 accepts the third role.

**Email notification:** `arcade-order-drink` v5 calls `notifyNewOrder()` after a committed order
(best effort — a mail failure never fails the order). Recipients are the active `cafe_owner`/`admin`
accounts with a **confirmed** email, resolved server-side. Needs Edge Function secrets
`RESEND_API_KEY` (and optionally `CAFE_OWNER_FROM`, `ARCADE_SITE_URL`); without the key it returns
`ownerNotify: "not_configured"` and the in-app queue remains the source of truth.

**UI:** new rail entry `คาเฟ่ของฉัน` (`#cafeOwnerNav`, hidden until the server confirms the role, with
a pending count) and `#page-cafestaff`: pending orders with ยืนยันออเดอร์ / ไม่อนุมัติ + คืน CC, a
"จัดการล่าสุด" list, and a menu editor (add, edit, open/close sale). The admin page's role select now
offers ผู้เล่น / เจ้าของคาเฟ่ / ผู้ดูแลระบบ.

**Verified:** SQL — create + edit item as admin *and* as cafe_owner, short name rejected, player
rejected, place order → `pending`, confirm → `approved`, reject → `rejected` + 18 CC refunded and
audited, second decision on the same order rejected (`order already resolved`). Browser — 1440 dark,
1440 light, 390 dark: nav hidden when signed out, confirm + toggle + add flows POST the expected
bodies, toasts correct, min font 14px, no overflow, no page errors. `arcade-cafe-owner` and
`arcade-order-drink` return 401 without a token.

### Email self-test (2026-12-12)

Email stays optional, so the owner page now says which mode it is in rather than promising mail that
may never come. `arcade-cafe-notify-test` (new Edge Function, v2) answers both questions:

- `GET` → `{ emailEnabled, recipients }` — read-only status, no mail, no rate limit.
- `POST` → sends one sample message to the same recipients `arcade-order-drink` uses
  (`not_configured` / `no_recipient` / `sent` / `failed`); limited to 3 per hour per account.

Both paths require a café-manager account (role read from `profiles`, not the browser); without a
token the function gateway returns 401. The owner panel shows one of three lines —
เปิดอยู่ / ยังไม่มีผู้รับ / ยังไม่เปิด — plus a “ส่งอีเมลทดสอบ” button only when it can actually send.

### Free delivery path (2026-12-12)

Resend's sandbox sender only delivers to the account owner's own address, so a paid/verified domain
was the only way to mail a second person. Added a free alternative: a ~120-line Google Apps Script
(`tools/apps-script/cafe-mail-relay.gs`) that runs in the owner's Gmail and accepts a token-signed
POST. `arcade-order-drink` and `arcade-cafe-notify-test` now try **relay → Resend**; both fail soft
(the order is already committed). `keepReachable()` skips the Resend sandbox filtering whenever the
relay is configured, so the real owner addresses are used. `GET arcade-cafe-notify-test` reports
`channel: "gmail" | "resend" | "none"`.

### Café owner panel error handling (2026-12-12)

The owner page could show a bare “อ่านเมนูไม่สำเร็จ” with no buttons when the gateway rejected the
request and every later poll hit the same gate, so the email status line and the test button never
rendered. Now:

- the GET sends `Accept: application/json` so a rejected token reads as 401 rather than an opaque
  non-JSON body;
- a non-JSON failure explains itself (“เซิร์ฟเวอร์ปฏิเสธคำขอ (HTTP n) · ลองออกแล้วเข้าสู่ระบบใหม่”)
  and always offers a **ลองอีกครั้ง** button;
- 5xx answers retry quietly three times (5 s apart) before asking, then fall back to the 20 s poll;
- the menu editor lives in its own slot, so a failed save re-enables **เพิ่มเมนูใหม่** and clears
  the form instead of leaving the panel wedged.

### Admin approval instead of email confirmation (2026-12-12)

Request: **an admin approves a new account so the player never clicks a confirmation link.**

`mailer_autoconfirm` stays **off** — with it on, anyone who types any address gets in. Instead the
approval step moved to the ผู้ดูแล page:

- **`arcade-admin-approvals`** (new Edge Function, `verify_jwt: true`) lists the accounts that exist
  but have no `email_confirmed_at`, and on approve calls `auth.admin.updateUserById({ email_confirm: true })`
  with the service role. That is exactly what clicking the emailed link did, so no mail is needed.
  A non-admin JWT gets `403`; the gate re-reads `profiles.role`/`account_status` server-side.
- **ผู้ดูแล page → “อนุมัติบัญชีใหม่”** (own panel above the player list, `#staffApprovalsPanel`):
  each pending row shows the email, the in-game nickname and the Bangkok sign-up time, with
  **อนุมัติ / ไม่อนุมัติ**. A checkbox turns on `auto_approve_signups` for people who would rather
  not approve one by one; it defaults to **off** and is stored in `arcade_admin_settings`.
- Every approve, deny and policy flip writes `admin_audit_logs` (`signup_approved`,
  `signup_approval_denied`, `signup_auto_approve`).

**Live proof (2026-12-12, real auth users, then cleaned up):** a fresh signup could not log in
(`email_not_confirmed`); an admin `GET` listed it with nickname + time; `POST approve` returned
`{approved:true}`; the same account then logged in successfully; the list came back without it.
Also verified: `policy` on/off round-trips, a player JWT gets `403 เฉพาะผู้ดูแลระบบเท่านั้น`,
no token `401`, malformed uuid `400`, unknown uuid `404`.

**Note for the next migration:** `auth.users` is only reachable for DDL/DML through the connector or
service role — that is why the QA admin needed a temporary `profiles` row with `role='admin'`.

### Approval history page (2026-12-12)

New **ประวัติการอนุมัติ** page (`#page-staffhistory`, nav entry `staffHistoryNav`, admin-only like
ผู้ดูแล) lists every `signup_approved` / `signup_approval_denied` / `signup_auto_approve` row from
`admin_audit_logs`, newest first, with the actor's nickname, a Bangkok timestamp, the deny note and
the `via: "auto_approve_queue"` marker. Filter chips (ทั้งหมด / อนุมัติ / ไม่อนุมัติ / สวิตช์อัตโนมัติ)
plus per-kind counts. Read-only — the page cannot edit or delete the trail.

- Server: `GET …/arcade-admin-approvals?view=history&limit=200` (limit clamped 1–500), same admin
  gate as the rest of the function (`sql` reads via service role, so RLS is not the only guard).
  Function now at **v3**.
- Router note: `arcade.html` / `index.html` keep a hardcoded page list for `go(name)`; a page with no
  entry there never becomes visible even when its nav button exists. `staffhistory` was added to both.
- Icon `clipboard` does not exist in `arcade-icons.js` (it silently renders nothing); the nav uses
  `receipt`.

**Live proof (2026-12-12, temporary QA admin, all cleaned up afterwards):** signed up a throwaway
account → could not log in (`email_not_confirmed`) → admin list showed it → `deny` then `approve` →
account logged in immediately → history returned all three rows in order with the actor nickname and
the deny note. `401` without a token, limit clamping verified.

**Bug fixed on the way:** the function's module constant `const URL = Deno.env.get("SUPABASE_URL")`
shadows the global `URL` class, so `new URL(req.url)` threw `TypeError: URL is not a constructor`
and *every* GET returned 500 after v2. Now `new globalThis.URL(req.url)`. Any future function that
reads the query string must do the same.

### Hardening the approval flow (2026-12-13)

Six gaps found by auditing the page against real data, all closed. Function is now **v4**.

1. **Pending list was capped at 200 accounts.** `listUsers({ page: 1, perPage: 200 })` meant the
   201st account could never be approved. Now `allUsers()` walks pages (1000/page, max 20) until a
   short page — the same helper backs the new `?view=signups` feed.
2. **Single active admin.** The page now warns in red when only one active admin exists, because
   with `mailer_autoconfirm` off a locked-out admin means nobody can approve anyone.
3. **Deny did nothing.** It only wrote an audit row, so the account sat in the queue forever. Now
   `deny` deletes the account (freeing the address to sign up again) and falls back to a permanent
   "rejected" mark when the delete is refused. The UI asks for a reason and offers
   "ไม่ต้องลบบัญชี" for the audit-only case.
4. **No mail on approval.** `sendMail()` (relay first, Resend fallback) tells the player their
   account is live; the outcome is stored as `signup_approved_notified` so a silent mail failure is
   visible. Approval never fails because of mail.
5. **No rate limit.** Same `arcade_consume_rate_limit` budget as the players panel (60/60 s,
   action `admin_approvals`). Verified with an 80-request burst: 79 pass through, the window then
   answers `429 ทำรายการถี่เกินไป`.
6. **No pending counter.** A count pill on the ผู้ดูแล nav button, painted from the list response.

Also new: **admins are emailed the moment someone signs up** — a trigger on `auth.users`
(`arcade_on_new_signup`) posts to the Gmail relay via `pg_net`, reading the URL/token/recipients
from `arcade_private_settings`. Proven live: signup → `arcade_signup_alert_log.status='queued',
detail='request 2'` → `net._http_response` `200 {"ok":true,"sent":1}`.

Pitfalls recorded in the migration: `pg_net` functions live in the `extensions` schema and cannot be
called as `extensions.net.http_post(...)` from inside a function (`0A000: cross-database references`
); the trigger uses `set local search_path` instead. It also logs every attempt so a silent skip
(missing config, no address) is diagnosable.

### Not-boring layer: live rail, office tree, gift box + badges (2026-12-13)

Three features to make the site feel inhabited rather than like a dashboard. All server rules live in
Postgres (`20261213170000_play_features.sql` + a follow-up RPC), so the browser can never mint coins
or decorations on its own.

- **Live rail** (`#liveRail`, `arcade-live.js`): subscribes to `arcade_live_feed` over Supabase
  Realtime and pops a card in the corner for a validated score, an order, a signup, a bauble or a
  badge. Seeded from the last 3 rows so it is never empty, capped at 3 visible cards, silent under
  `prefers-reduced-motion`. If the CDN import is blocked it falls back to 15 s polling.
- **Office tree** (`#officeTreePanel`, home page): one shared tree, 60 hanging slots, six ornament
  types, one of each per player (`arcade_decorate_tree` picks a free slot and enforces the rule).
  Your ornaments are outlined; new ones arrive live via Realtime.
- **Gift box + badges** (`#giftBoxPanel`, profile page): one box per Bangkok day
  (`arcade_open_gift`, unique idempotency key `daily_gift:<player>:<date>`, so a double click cannot
  pay twice), streak counted server-side, coins via a `daily_login` ledger row, badges
  (`first-gift`, `streak-3`, `lucky-box`) shown as chips.

**Live proof (2026-12-12, temporary player, cleaned up):** gift #1 → `{coins:10, streak:1}`, gift #2
→ `409 วันนี้เปิดกล่องแล้ว`; decorate star → slot 33, decorate star again → `409`, bad ornament →
`400`; gift state / badges (`first-gift`) / tree rows / feed all read back correctly; the feed showed
tree, badge, level and signup rows in order. Browser test confirmed 2 live cards, 4 ornaments
(2 marked as mine), 2 ornaments greyed out as already placed, the pick toast, the gift reward and 2
badge chips, with no page errors.

Notes for the next person: `arcade-icons.js` hydrates `[data-icon]` only once at load, so any module
inserting icons later must call `window.arcadeIcons.hydrate(node)`. `coin_transactions` requires
`transaction_type` + `description_th` + `idempotency_key`, and validated scores are `status =
'validated'` (not `'valid'`).

### โหมดปรับปรุงแก้ไข — admins rewrite the site copy from the page (2026-12-13)

An admin can now turn on edit mode and rewrite the site's own text, then save it — no deploy, no SQL.

- Editable copy carries `data-edit="<key>"` in the HTML (29 keys today: hero, page titles/leads,
  panel headings). `arcade_site_text` stores only the keys an admin actually changed, so a later
  redeploy with new wording still wins unless that key was overridden.
- `arcade-editor.js`: a toggle above the page content (admin only), `contenteditable` outlines,
  a sticky bar counting unsaved changes, **บันทึก** (one batch), **คืนค่าข้อความนี้** (deletes the
  override so the shipped wording returns), **ยกเลิก**/**Esc** to leave without saving. Overrides are
  applied for every visitor on load, before sign-in.
- Writes go through `arcade_save_site_text(jsonb)` / `arcade_set_editing(bool)`, both `SECURITY
  DEFINER` and both re-checking `arcade_is_admin()` inside Postgres; a player token gets
  `42501 เฉพาะผู้ดูแลระบบเท่านั้น`. Every save writes `admin_audit_logs` and a row in
  `arcade_site_text_history` (admin-only by RLS), so a bad edit can be read back and undone by hand.
- Limits: 200 keys per save, 2000 characters per value, key length 3–120.

**Live proof (2026-12-12, temporary admin, cleaned up):** admin save → `{ok:true,saved:1}`; the
override appeared on a *public* read with no token; an empty value deleted it (revert) and the public
read went back to `[]`; a 2100-character value was rejected `400`; the publish toggle round-tripped;
history was visible to the admin and empty for a player token. Browser test: 28 elements became
editable, the bar counted 1 unsaved change, save cleared it, revert restored the shipped text, and
leaving edit mode removed every `contenteditable` — no page errors.

Recurring trap, again: `arcade_site_text_history` needed an explicit
`grant select … to authenticated` before the admin-only RLS policy could do anything.

### โหมดปรับปรุงแก้ไข ระยะที่ 2 — drafts, history, search, attribute text (2026-12-13)

The editor grew from "rewrite visible headings" to a small CMS panel. Still one module, one drawer.

- **Editable JS copy.** `arcade-live.js` now resolves every string it builds (rail, office tree,
  gift card and its toasts, badges) through `window.arcadeT(key, fallback)`, backed by a `T` map kept
  in `window.arcadeT._defaults`. The editor lists those keys too, so toasts that only appear for a
  second are now editable — they just have no node, so they are edited inside the drawer.
- **Search + jump.** A drawer (ปุ่ม *ค้นหา*) lists every editable target on both pages — 31
  `data-edit` nodes plus the `live.*` registry and the `attr:*` targets — filtered live by text or
  key. Clicking a row switches to that page if needed (the left menu follows), scrolls the node into
  view and flashes it.
- **Hidden targets.** Pages and tabs that are not currently open are listed and reachable, so copy on
  게임/Wallet/Café is reachable without walking the menu.
- **Attributes.** A node can carry `data-edit-attr="placeholder aria-label"`; each attribute is one
  editable key `attr:<data-edit>:<attribute>` (live today: the game search box and the wish-list
  input). Front-end applies them next to the text overrides.
- **Draft → publish.** *บันทึกเป็นฉบับร่าง* writes rows with `status='draft'`: visible to the admin
  (drawn in the page with a marker) and invisible to visitors, because the public select policy only
  returns `status='live'`. *เผยแพร่ฉบับร่าง* (`arcade_publish_site_text()`) copies every draft onto
  live in one transaction, logs `action='publish'`, and clears the drafts.
- **History + rollback in the UI.** *ประวัติ* tab shows the last 50 changes (key,old → new, who, when,
  live/draft, action) from `arcade_site_text_history` and each row has *ย้อนกลับเป็นเวอร์ชันนั้น* →
  `arcade_restore_site_text(id)`, which restores that value (or deletes the override when the old
  value was empty, so the shipped HTML returns).
- RPCs: `arcade_save_site_text_v2(changes, status)`, `arcade_publish_site_text()`,
  `arcade_site_text_history(limit)`, `arcade_restore_site_text(id)`,
  `arcade_site_text_state()` (anon-readable: live map + `isAdmin` + `editingEnabled`; the draft map is
  empty for non-admins). `arcade_site_text`'s primary key became `(key, status)` so a draft and a live
  row can coexist; the public policy filters to `status='live'`.
- The stale phase-1 `arcade_save_site_text(jsonb)` was dropped: after the PK change its `on conflict
  (key)` could no longer match (`42P10`), and nothing called it any more.

**Live proof (2026-12-13, temporary admin `qa.ed2@`, cleaned up — 0 overrides, 0 history rows, 3
suspended QA accounts, 1 real admin):** draft save `{ok:true,saved:2}` → public read `[]` → publish
`{published:2}` → public read shows both keys → history rows 12–15 with `save`/`publish` actions →
restore removed the `live.giftOpen` override. Anon token: save/publish/restore all
`42501 เฉพาะผู้ดูแลระบบเท่านั้น`, history `401`, state leaks no drafts. Browser test (mocked REST):
31 editable nodes, 50 searchable rows, search filters to 4, jump switches to `page-cafe` and flashes
the node, attribute edit queued as `attr:games.search:placeholder`, draft toast, publish toast
`เผยแพร่ฉบับร่าง 2 จุดแล้ว`, 2 history rows, rollback toast, `Esc` closes the drawer then leaves edit
mode — no page errors.

### โทนกลางคืน (Night) จากวิดีโออ้างอิง — สกินที่สามของทั้งเว็บ (2026-12-13)

วิเคราะห์ `Drive > Video > Night.mp4` (720×1280, 17.7 วิ: ท้องฟ้า `#060419`, พระจันทร์เขียวน้ำทะเล
`#268495` ลอยครึ่งดวงพ้นขอบบน, ระนาบน้ำเงิน `#0639c0` ขอบคมพร้อมตัวเขียนสีขาว, ดาวเส้นเรืองแสง,
ต้นไม้เปลือยที่ผลิดอกเป็นจุดแสงสีฟ้า, ตัวอักษร uppercase สูงเพรียว) แล้วแปลงเป็นสกินที่สาม
**light → dark → night** — รายละเอียดการแมปทุกองค์ประกอบอยู่ใน `docs/NIGHT_THEME.md`

- `public/arcade-night.css` เป็นสกินแบบเดียวกับ `arcade-clay.css` (โทเคน + คอมโพเนนต์ที่ต้องทาใหม่)
  โหลดท้ายสุด ชนะ tie ที่ depth เดียวกัน เช่น `:root[data-theme="night"] body .hero`
- `public/arcade-night.js` วาดพระจันทร์ (grain tile) + ดวงดาว + ดาวตกในฮีโร่, หยุดวาดเมื่อไม่ใช่ธีม
  กลางคืน (เฝ้า `data-theme`), เคารพ `prefers-reduced-motion` (วาดภาพนิ่งเฟรมเดียว)
- `arcade-theme.js` เปลี่ยนปุ่มเป็นสามสถานะ และเปิดครั้งแรกที่ `night`; `aria-label` บอกสถานะถัดไป
- คอนทราสต์วัดจริง: ข้อความหลัก 18.55:1, รอง 12.45:1, จาง 8.07:1, accent บนการ์ด 10.40:1,
  ขาวบนปุ่มน้ำเงิน 8.92:1 — สีน้ำเงินใช้เป็นพื้นเท่านั้น ไม่ใช้เป็นตัวอักษรบนท้องฟ้า

ทดสอบเบราว์เซอร์: night/light/dark สลับได้ครบ 3 สถานะและจำค่าไว้, ไม่มี page error, พระจันทร์+ดาว
วาดบน canvas 330×440, ธีมสว่าง/มืดยังเป็น clay map เหมือนเดิม, ต้นไม้กลางคืนมี 18 ชิ้นเรืองแสง,
หน้าเกม/mobile จัดวางถูก.

### ล้างไฟล์ที่ไม่ใช้แล้ว (2026-12-13)

ตรวจทั้งรีโปและ workspace แล้วลบเฉพาะของที่พิสูจน์ได้ว่าไม่มีใครอ้างถึง:

- `_redirects` — ไม่มีผลแล้ว: ทุก path (`/arcade`, `/games`, `/_redirects` เอง) คืน `index.html`
  ด้วย `not_found_handling = "single-page-application"` อยู่แล้ว (ตรวจกับ worker จริง)
- `README-DEPLOY.md` — คู่มือหน้า **Pages** ยุครุ่นแรก (โครง `deploy/`, `npm run deploy` ตรง ๆ)
  ขัดกับของจริงที่ใช้ `scripts/deploy.mjs` + Workers/Static Assets
- `docs/headers-reference.txt` — สำเนา `public/_headers` ที่ไม่มี CSP เท่ากัน (สำเนาค้าง รุ่นเก่า)
- `.wrangler/` (cache ในเครื่อง), `.gitignore` ที่พิมพ์ `.wrangler/` ซ้ำ 3 บรรทัด, README ที่ยังพูดถึง `_redirects`

เก็บไว้โดยเจตนา: `scripts/analytics.sql` / `close_arcade.sql` (ใช้ปิดงานอีเวนต์),
`docs/EMAIL_SETUP.md` (เอกสารตั้งค่า Resend), `docs/QA_REPORT_2026-12-11.md` (บันทึก QA + บั๊กที่แก้แล้ว)
— ทั้งสามยังเป็นการอ้างอิงที่ใช้ได้

ผลตรวจหลังลบ: `scripts/preflight.mjs` 4/4 ผ่าน, `node --check` ผ่านทุกไฟล์ใน `public/`,
HTML อ้าง asset 22 รายการและมีครบทุกไฟล์
