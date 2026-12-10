#!/usr/bin/env node
/**
 * Read-only pre-launch check for the Christmas Office Arcade.
 *
 *   node scripts/preflight.mjs
 *   node scripts/preflight.mjs --smtp-checked        # assert the mail rate limit was raised
 *   node scripts/preflight.mjs --url <worker-url>    # override the Worker base URL
 *   SUPABASE_SERVICE_KEY=... node scripts/preflight.mjs --deep
 *
 * Two layers:
 *  1. Public layer (always runs): Worker URL serves the app, and the auth settings Supabase exposes
 *     to the publishable key. No secret is required.
 *  2. Deep layer (only with --deep + SUPABASE_SERVICE_KEY in the environment): reads the content
 *     tables so game windows, reward prices and the coin ledger can be checked. The key is read
 *     from the environment and never printed.
 *
 * The privileged SQL in scripts/preflight.sql covers nearly the same ground and can simply be run
 * in the SQL editor; this script exists so the check can be run in one command from the repo.
 *
 * Read-only: only GETs. Never inserts, never seeds, never deletes.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const configSrc = readFileSync(join(here, '..', 'public', 'arcade-config.js'), 'utf8');

const argOf = name => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : null;
};

const SUPABASE_URL = argOf('--supabase') || configSrc.match(/supabaseUrl:\s*"([^"]+)"/)?.[1];
const ANON = configSrc.match(/publishableKey:\s*"([^"]+)"/)?.[1];
const SERVICE = process.env.SUPABASE_SERVICE_KEY || null;
const WORKER = argOf('--url') || 'https://arcade.sankroong-emchai-github.workers.dev';
const SMTP_CHECKED = process.argv.includes('--smtp-checked');
const DEEP = process.argv.includes('--deep') && Boolean(SERVICE);

if (!SUPABASE_URL || !ANON) {
  console.error('Could not read supabaseUrl / publishableKey from public/arcade-config.js');
  process.exit(2);
}

const results = [];
const record = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const skip = (name, why) => {
  results.push({ name, ok: true, skipped: true });
  console.log(`SKIP  ${name}  — ${why}`);
};

async function api(path, key) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} ${text.slice(0, 120)}`);
  return text ? JSON.parse(text) : null;
}

// ---- layer 1: public ------------------------------------------------------------------------
try {
  const res = await fetch(WORKER, { redirect: 'follow' });
  const body = await res.text();
  const ok = res.ok && /arcade/i.test(body) && /arcade-sheep\.js/.test(body);
  record('Worker URL serves the arcade app at /', ok, `HTTP ${res.status}`);
} catch (error) {
  record('Worker URL serves the arcade app at /', false, error.message);
}

try {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: ANON } });
  const settings = await res.json();
  record('Email confirmation required (no auto-confirm)', settings.mailer_autoconfirm === false,
    `mailer_autoconfirm=${settings.mailer_autoconfirm}`);
  record('Email sign-in provider enabled', settings.external?.email === true,
    `email=${settings.external?.email}`);
  record('Anonymous sign-in disabled', settings.external?.anonymous !== true,
    `anonymous=${settings.external?.anonymous}`);
  if (SMTP_CHECKED) {
    skip('Mail rate limit raised for event day', 'not exposed by /auth/v1/settings — check the dashboard (Authentication → Rate Limits)');
  } else {
    skip('Mail rate limit raised for event day', 'run with --smtp-checked after configuring SMTP');
  }
  skip('Password minimum length >= 8 and redirect allow-list', 'not exposed publicly — covered by scripts/preflight.sql / the dashboard');
} catch (error) {
  record('Auth settings readable', false, error.message);
}

// ---- layer 2: deep (service key, opt-in) ----------------------------------------------------
if (!DEEP) {
  skip('Content checks (games, rewards, board, ledger)', 'pass --deep with SUPABASE_SERVICE_KEY, or run scripts/preflight.sql');
} else {
  try {
    const games = await api('/rest/v1/games?select=id,is_enabled,max_score,scoring_rules,available_until&order=id', SERVICE);
    const enabled = games.filter(g => g.is_enabled);
    const ceilinged = enabled.every(g => Number(g.max_score) > 0 && Number(g.scoring_rules?.server_validation?.max_points_per_second) > 0);
    record('8 games enabled with per-game ceilings', enabled.length === 8 && ceilinged, `${enabled.length} enabled`);
    const closed = games.filter(g => g.available_until && new Date(g.available_until) < new Date());
    record('No game window closed in the past', closed.length === 0, closed.map(g => g.id).join(', ') || 'all open');
  } catch (error) {
    record('Games readable', false, error.message);
  }

  try {
    const rewards = await api('/rest/v1/rewards?select=id,name_th,coin_price,is_enabled,stock_remaining', SERVICE);
    const open = rewards.filter(r => r.is_enabled);
    record('Reward catalogue open and priced',
      open.length > 0 && open.every(r => Number(r.coin_price) > 0 && Number(r.stock_remaining ?? 0) >= 0),
      `${open.length} enabled; ${Math.min(...open.map(r => r.coin_price))}..${Math.max(...open.map(r => r.coin_price))} CC`);
  } catch (error) {
    record('Rewards readable', false, error.message);
  }

  try {
    const rows = await api('/rest/v1/leaderboard_snapshots?select=period_type,period_start,game_id,player_id,rank', SERVICE);
    const overall = rows.filter(r => r.period_type === 'overall' && r.period_start === null && r.game_id === null);
    const uniquePlayers = new Set(overall.map(r => r.player_id)).size;
    record('Exactly one "overall" board set', uniquePlayers === overall.length, `${overall.length} overall rows`);
    const seen = new Set();
    const dupes = [];
    for (const row of rows) {
      const key = `${row.period_type}|${row.game_id || '-'}|${row.period_start || '-'}|${row.rank}`;
      if (seen.has(key)) dupes.push(key);
      seen.add(key);
    }
    record('No duplicate rank inside a board', dupes.length === 0, dupes.slice(0, 3).join(', ') || `${rows.length} rows`);
  } catch (error) {
    record('Leaderboard snapshots readable', false, error.message);
  }

  try {
    const ledger = await api('/rest/v1/coin_transactions?select=player_id,delta_cc,idempotency_key', SERVICE);
    const keys = new Map();
    const dupes = [];
    for (const row of ledger) {
      if (!row.idempotency_key) continue;
      if (keys.has(row.idempotency_key)) dupes.push(row.idempotency_key);
      keys.set(row.idempotency_key, true);
    }
    record('No duplicated idempotency key in the ledger', dupes.length === 0, `${ledger.length} rows, ${dupes.length} dupes`);
    const totals = new Map();
    for (const row of ledger) totals.set(row.player_id, (totals.get(row.player_id) || 0) + Number(row.delta_cc));
    const negative = [...totals.entries()].filter(([, t]) => t < 0);
    record('No player holds a negative balance', negative.length === 0,
      negative.length ? negative.map(([id, t]) => `${id.slice(0, 8)}=${t}`).join(', ') : 'ok');
  } catch (error) {
    record('Coin ledger readable', false, error.message);
  }

  try {
    const events = await api('/rest/v1/arcade_events?select=id,status,ends_at', SERVICE);
    const live = events.filter(e => !e.ends_at || new Date(e.ends_at) > new Date());
    record('Events: empty table (UI shows empty state) or a live event', events.length === 0 || live.length > 0,
      `${events.length} rows`);
  } catch (error) {
    record('Events readable', false, error.message);
  }
}

const failed = results.filter(r => !r.ok);
const ran = results.filter(r => !r.skipped);
console.log(`\n${ran.length - failed.length}/${ran.length} checks passed (${results.length - ran.length} skipped).`);
if (!SMTP_CHECKED) console.log('Reminder: SMTP, mail rate limit and password minimum are verified by hand — docs/SMTP_AND_GO_LIVE.md §A.');
process.exit(failed.length ? 1 : 0);
