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



const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECISIONS = new Set(["approved", "ready_for_collection", "collected", "rejected", "cancelled"]);

/* Staff queue for reward requests.
   GET  -> pending/active requests (service_role-only view, admins only)
   POST -> { redemptionId, decision, note } applies a decision through
           arcade_admin_resolve_redemption(), which writes admin_audit_logs.
   Admin identity comes from the verified JWT + profiles.role = 'admin'. */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight(req);
  if (req.method !== "GET" && req.method !== "POST") {
    return responseJson(req, { error: "\u0e23\u0e2d\u0e07\u0e23\u0e31\u0e1a\u0e40\u0e09\u0e1e\u0e32\u0e30 GET \u0e2b\u0e23\u0e37\u0e2d POST" }, 405);
  }
  try {
    const { user, admin } = await requirePlayer(req);
    const { data: me, error: meError } = await admin.from("profiles").select("role").eq("user_id", user.id).maybeSingle();
    if (meError) {
      console.error("admin role lookup failed", meError.code);
      throw new HttpError(503, "\u0e23\u0e30\u0e1a\u0e1a\u0e42\u0e1b\u0e23\u0e44\u0e1f\u0e25\u0e4c\u0e22\u0e31\u0e07\u0e44\u0e21\u0e48\u0e1e\u0e23\u0e49\u0e2d\u0e21");
    }
    if (!me || me.role !== "admin") throw new HttpError(403, "\u0e2b\u0e19\u0e49\u0e32\u0e19\u0e35\u0e49\u0e2a\u0e33\u0e2b\u0e23\u0e31\u0e1a\u0e40\u0e08\u0e49\u0e32\u0e2b\u0e19\u0e49\u0e32\u0e17\u0e35\u0e40\u0e17\u0e48\u0e32\u0e19\u0e31\u0e49\u0e19");

    if (req.method === "GET") {
      await enforceRateLimit(admin, user.id, "admin_queue", 60, 60);
      const { data, error } = await admin.from("arcade_redemption_queue")
        .select("id,reference_code,nickname,avatar,reward_name,category,coin_cost,status,admin_note,requested_at")
        .order("requested_at", { ascending: true }).limit(100);
      if (error) {
        console.error("admin queue read failed", error.code);
        throw new HttpError(503, "\u0e2d\u0e48\u0e32\u0e19\u0e04\u0e34\u0e27\u0e44\u0e21\u0e48\u0e2a\u0e33\u0e40\u0e23\u0e47\u0e08");
      }
      return responseJson(req, { items: data ?? [] }, 200);
    }

    await enforceRateLimit(admin, user.id, "admin_resolve", 30, 60);
    const body = await parseJson(req);
    if (typeof body.redemptionId !== "string" || !UUID.test(body.redemptionId)) {
      throw new HttpError(400, "\u0e23\u0e2b\u0e31\u0e2a\u0e04\u0e33\u0e02\u0e2d\u0e44\u0e21\u0e48\u0e16\u0e39\u0e01\u0e15\u0e49\u0e2d\u0e07");
    }
    if (typeof body.decision !== "string" || !DECISIONS.has(body.decision)) {
      throw new HttpError(400, "\u0e2a\u0e16\u0e32\u0e19\u0e30\u0e17\u0e35\u0e48\u0e08\u0e30\u0e15\u0e31\u0e49\u0e07\u0e44\u0e21\u0e48\u0e16\u0e39\u0e01\u0e15\u0e49\u0e2d\u0e07");
    }
    const note = body.note === undefined || body.note === null ? null : String(body.note).slice(0, 500);
    const { data, error } = await admin.rpc("arcade_admin_resolve_redemption", {
      p_actor_id: user.id,
      p_redemption_id: body.redemptionId,
      p_status: body.decision,
      p_admin_note: note,
    });
    if (error) {
      console.error("arcade_admin_resolve_redemption failed", error.code, error.message);
      const message = String(error.message ?? "");
      if (message.includes("not an active admin")) throw new HttpError(403, "\u0e2a\u0e34\u0e17\u0e18\u0e34\u0e4c\u0e44\u0e21\u0e48\u0e1e\u0e2d");
      if (message.includes("not found")) throw new HttpError(404, "\u0e44\u0e21\u0e48\u0e1e\u0e1a\u0e04\u0e33\u0e02\u0e2d\u0e19\u0e35\u0e49");
      throw new HttpError(409, "\u0e2d\u0e31\u0e1b\u0e40\u0e14\u0e15\u0e2a\u0e16\u0e32\u0e19\u0e30\u0e44\u0e21\u0e48\u0e2a\u0e33\u0e40\u0e23\u0e47\u0e08");
    }
    return responseJson(req, { ok: true, result: data }, 200);
  } catch (error) { return errorResponse(req, error); }
});
