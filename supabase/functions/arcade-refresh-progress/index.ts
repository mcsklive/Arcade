import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";
// Self-contained bundle: this file is uploaded through the Management API, which has no
// access to ../_shared. Keep the helper block byte-identical to supabase/functions/_shared/arcade.ts.

const URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("ARCADE_ALLOWED_ORIGIN") ?? "*").split(",").map(origin => origin.trim()).filter(Boolean);

// Allowed origins: exact strings, "*" for any, or a scheme-bound host wildcard such as
// "https://*.arena.site". Preview hosts rotate per session, so a narrow wildcard is the only
// workable allow-list; the JWT + active-profile check remains the real gate.
function originAllowed(origin: string): boolean {
  if (!origin) return false;
  const target = origin.toLowerCase();
  let parsed: URL | null = null;
  try { parsed = new URL(origin); } catch { parsed = null; }
  for (const raw of ALLOWED_ORIGINS) {
    const pattern = raw.toLowerCase();
    if (pattern === "*") return true;
    if (!pattern.includes("*")) { if (pattern === target) return true; continue; }
    const star = pattern.indexOf("*");
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (!target.startsWith(prefix)) continue;
    if (suffix.startsWith(".")) {
      const host = parsed?.hostname.toLowerCase() ?? "";
      const bare = suffix.slice(1);
      if (host === bare || host.endsWith(suffix)) return true;
    } else if (target.slice(prefix.length).endsWith(suffix)) return true;
  }
  return false;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function responseJson(req: Request, body: unknown, status = 200): Response {
  const origin = req.headers.get("origin") ?? "";
  const allowAll = ALLOWED_ORIGINS.includes("*");
  const allowed = allowAll || originAllowed(origin);
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Vary": "Origin" });
  if (allowed) headers.set("Access-Control-Allow-Origin", allowAll ? "*" : origin);
  headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, idempotency-key");
  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  headers.set("Access-Control-Max-Age", "600");
  return new Response(JSON.stringify(body), { status, headers });
}

function preflight(req: Request): Response {
  return responseJson(req, { ok: true });
}

async function parseJson(req: Request): Promise<Record<string, unknown>> {
  const size = Number(req.headers.get("content-length") ?? "0");
  if (size > 8192) throw new HttpError(413, "คำขอมีขนาดใหญ่เกินไป");
  let value: unknown;
  try {
    const text = await req.text();
    if (new TextEncoder().encode(text).byteLength > 8192) throw new HttpError(413, "คำขอมีขนาดใหญ่เกินไป");
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "รูปแบบคำขอไม่ถูกต้อง");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "รูปแบบคำขอไม่ถูกต้อง");
  return value as Record<string, unknown>;
}

function serviceKeyCandidates(): string[] {
  const keys: string[] = [];
  for (const direct of [Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), Deno.env.get("SUPABASE_SECRET_KEY"), Deno.env.get("SUPABASE_SECRET_KEY_DEFAULT")]) {
    if (direct) keys.push(direct);
  }
  const bundle = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (bundle) {
    try {
      const parsed = JSON.parse(bundle) as Record<string, unknown>;
      for (const value of Object.values(parsed)) if (typeof value === "string") keys.push(value);
    } catch { /* not JSON */ }
  }
  return [...new Set(keys)];
}

async function adminClient(): Promise<SupabaseClient> {
  const candidates = serviceKeyCandidates();
  if (!URL || !candidates.length) throw new HttpError(503, "บริการ Arcade ยังตั้งค่าไม่ครบ");
  let lastCode = "unknown";
  for (const key of candidates) {
    const client = createClient(URL, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const probe = await client.from("profiles").select("user_id", { head: true, count: "exact" }).limit(1);
    if (!probe.error) return client;
    lastCode = String(probe.error.code ?? "unknown");
  }
  console.error("Arcade service key rejected", lastCode);
  throw new HttpError(503, `ระบบโปรไฟล์ยังไม่พร้อม (${lastCode})`);
}

async function requirePlayer(req: Request): Promise<{ user: User; admin: SupabaseClient }> {
  if (!URL || !PUBLIC_KEY) throw new HttpError(503, "บริการ Arcade ยังตั้งค่าไม่ครบ");
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) throw new HttpError(401, "กรุณาเข้าสู่ระบบก่อน");
  const token = auth.slice(7).trim();
  if (!token || token.length > 4096) throw new HttpError(401, "เซสชันไม่ถูกต้อง");
  const client = createClient(URL, PUBLIC_KEY, { auth: { autoRefreshToken: false, persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
  const admin = await adminClient();
  const { data: profile, error: pe } = await admin.from("profiles").select("account_status").eq("user_id", data.user.id).maybeSingle();
  if (pe) {
    console.error("Arcade profile lookup failed", pe.code);
    throw new HttpError(503, `ระบบโปรไฟล์ยังไม่พร้อม (${pe.code ?? "unknown"})`);
  }
  if (!profile || profile.account_status !== "active") throw new HttpError(403, "บัญชีนี้ยังไม่สามารถใช้ Arcade ได้");
  return { user: data.user, admin };
}

async function enforceRateLimit(
  admin: SupabaseClient,
  playerId: string,
  action: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const { data, error } = await admin.rpc("arcade_consume_rate_limit", {
    p_player_id: playerId,
    p_action: action,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error("Arcade rate-limit RPC failed", error.code);
    throw new HttpError(503, "ระบบยังไม่พร้อม โปรดลองอีกครั้งภายหลัง");
  }
  if (data !== true) throw new HttpError(429, "ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่");
}

function validIdempotencyKey(req: Request, body: Record<string, unknown>): string {
  const key = req.headers.get("idempotency-key") ?? body.idempotencyKey;
  if (typeof key !== "string" || key.length < 8 || key.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(key)) {
    throw new HttpError(400, "ไม่พบรหัสคำขอที่ถูกต้อง");
  }
  return key;
}

function errorResponse(req: Request, error: unknown): Response {
  if (error instanceof HttpError) return responseJson(req, { error: error.message }, error.status);
  console.error("Unhandled Arcade Edge Function error", error);
  return responseJson(req, { error: "ระบบขัดข้องชั่วคราว โปรดลองอีกครั้งภายหลัง" }, 500);
}


const PLAYER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Mission / achievement refresh for the caller only.
   The server derives all progress from validated scores, so this endpoint can be called as often
   as the UI likes: rewards are idempotent (mission:<id>:<day>, achievement:<id>) and the player id
   comes from the verified JWT, never from the request body. */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight(req);
  if (req.method !== "POST") return responseJson(req, { error: "\u0e23\u0e2d\u0e07\u0e23\u0e31\u0e1a\u0e40\u0e09\u0e1e\u0e32\u0e30\u0e04\u0e33\u0e02\u0e2d POST" }, 405);
  try {
    const { user, admin } = await requirePlayer(req);
    await enforceRateLimit(admin, user.id, "refresh_progress", 60, 60);

    let body: Record<string, unknown> = {};
    try { body = await parseJson(req); } catch { body = {}; }
    const claimed = body.playerId;
    if (claimed !== undefined && (typeof claimed !== "string" || !PLAYER_UUID.test(claimed))) {
      throw new HttpError(400, "\u0e23\u0e39\u0e1b\u0e41\u0e1a\u0e1a\u0e1c\u0e39\u0e49\u0e40\u0e25\u0e48\u0e19\u0e44\u0e21\u0e48\u0e16\u0e39\u0e01\u0e15\u0e49\u0e2d\u0e07");
    }
    if (typeof claimed === "string" && claimed.toLowerCase() !== user.id.toLowerCase()) {
      throw new HttpError(403, "\u0e41\u0e01\u0e49\u0e44\u0e02\u0e04\u0e27\u0e32\u0e21\u0e04\u0e37\u0e1a\u0e2b\u0e19\u0e49\u0e32\u0e02\u0e2d\u0e07\u0e1c\u0e39\u0e49\u0e2d\u0e37\u0e48\u0e19\u0e44\u0e21\u0e48\u0e44\u0e14\u0e49");
    }

    const runId = `refresh:${user.id.slice(0, 8)}:${Date.now()}`;
    const { data, error } = await admin.rpc("arcade_award_missions_and_achievements", {
      p_player_id: user.id,
      p_cause: "refresh",
      p_run_id: runId,
    });
    if (error) {
      console.error("arcade_award_missions_and_achievements RPC failed", error.code);
      throw new HttpError(503, "\u0e23\u0e30\u0e1a\u0e1a\u0e2d\u0e31\u0e1b\u0e40\u0e14\u0e15\u0e04\u0e27\u0e32\u0e21\u0e04\u0e37\u0e1a\u0e2b\u0e19\u0e49\u0e32\u0e44\u0e21\u0e48\u0e2a\u0e33\u0e40\u0e23\u0e47\u0e08");
    }
    return responseJson(req, { refreshed: true, result: data }, 200);
  } catch (error) { return errorResponse(req, error); }
});
