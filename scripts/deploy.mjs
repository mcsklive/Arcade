#!/usr/bin/env node
// Deploy the static site to Cloudflare Workers.
//
// Why this exists: the site is plain files, and Cloudflare's edge cached them aggressively
// ("cf-cache-status: HIT" with a stale etag survived a fresh deploy, and two Workers serve the
// same hostnames). A deploy could therefore "succeed" while players kept getting old JS.
// This script stages a copy of ./public, appends ?v=<content-hash> to every arcade-*.js/css
// reference in the two HTML entry points, then deploys that staged copy to BOTH workers.
//
// Usage (token never goes into a file):
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/deploy.mjs
//
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
// Staged OUTSIDE the repo: wrangler writes its own .wrangler/ cache into its cwd, and that
// must never become a deployed asset (it happened once and polluted the upload).
const stage = mkdtempSync(join(tmpdir(), 'arcade-deploy-'));
const configHome = mkdtempSync(join(tmpdir(), 'arcade-cfg-'));
const targets = ['christmas-arcade', 'arcade'];
const assetRef = /((?:\.\/|\/)arcade-[a-z0-9]+(?:-[a-z0-9]+)*)\.(js|css)/g;

if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
  console.error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set for this command only.');
  process.exit(1);
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(join(repo, 'public'), stage, { recursive: true });

const hashOf = (rel) => {
  const file = join(stage, rel.replace(/^\.?\//, ''));
  if (!existsSync(file)) throw new Error(`HTML references a file that does not exist: ${rel}`);
  return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8);
};

for (const page of ['arcade.html', 'index.html']) {
  const path = join(stage, page);
  const before = readFileSync(path, 'utf8');
  const after = before.replace(assetRef, (match, base, ext) => `${base}.${ext}?v=${hashOf(`${base}.${ext}`)}`);
  writeFileSync(path, after);
  console.log(`${page}: ${(after.match(/\?v=/g) || []).length} asset references stamped`);
}

writeFileSync(join(stage, 'wrangler.toml'),
  'compatibility_date = "2026-12-09"\n[assets]\ndirectory = "./"\nnot_found_handling = "single-page-application"\n');

let failed = false;
for (const name of targets) {
  const toml = readFileSync(join(stage, 'wrangler.toml'), 'utf8');
  writeFileSync(join(stage, 'wrangler.toml'), `name = "${name}"\n${toml}`);
  console.log(`\n=== deploying ${name}`);
  const run = spawnSync('npx', ['wrangler@4.86.0', 'deploy'], {
    cwd: stage,
    stdio: 'inherit',
    env: { ...process.env, CI: '1', XDG_CONFIG_HOME: configHome, WRANGLER_LOG_PATH: join(configHome, 'logs') },
  });
  if (run.status !== 0) { failed = true; console.error(`deploy of ${name} failed`); }
  writeFileSync(join(stage, 'wrangler.toml'), toml);
}
process.exit(failed ? 1 : 0);
