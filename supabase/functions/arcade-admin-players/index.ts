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
const ROLES = new Set(["player", "cafe_owner", "admin"]);
const STATUSES = new Set(["active", "suspended"]);

/* Account access management (phase 11). Admins only, enforced twice: the JWT's profile must be
   an active admin here, and arcade_admin_set_player_access() checks it again inside Postgres.
   GET  -> { items: [...] } players with role + account_status + a light activity summary
   POST -> { userId, role?, accountStatus?, note? } applies a change and writes admin_audit_logs
   Every change is audited; the last active admin cannot be demoted or suspended, and nobody
   can change their own access (two accounts are never locked out and an admin never
   accidentally stranding the site without an admin). */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight(req);
  if (req.method !== "GET" && req.method !== "POST") {
    return responseJson(req, { error: "รับเฉพาะ GET หรือ POST" }, 405);
  }
  try {
    const { user, admin } = await requirePlayer(req);
    const { data: me, error: meError } = await admin.from("profiles").select("role").eq("user_id", user.id).maybeSingle();
    if (meError) {
      console.error("admin role lookup failed", meError.code);
      throw new HttpError(503, "ระบบโปรไฟล์ยังไม่พร้อม");
    }
    if (!me || me.role !== "admin") throw new HttpError(403, "หน้านี้สำหรับผู้ดูแลเท่านั้น");

    if (req.method === "GET") {
      await enforceRateLimit(admin, user.id, "admin_players", 60, 60);
      const { data: profiles, error } = await admin.from("profiles")
        .select("user_id,nickname,avatar,frame,role,account_status,created_at,updated_at")
        .order("created_at", { ascending: true }).limit(200);
      if (error) {
        console.error("admin player list failed", error.code);
        throw new HttpError(503, "อ่านรายชื่อผู้เล่นไม่สำเร็จ");
      }
      // A light, read-only activity summary: balances come from the ledger, counts from sessions.
      const ids = (profiles ?? []).map((row) => row.user_id);
      const balances = new Map<string, number>();
      if (ids.length) {
        const { data: ledger } = await admin.from("coin_transactions")
          .select("player_id,delta_cc").in("player_id", ids).limit(5000);
        for (const row of ledger ?? []) {
          balances.set(row.player_id, (balances.get(row.player_id) ?? 0) + Number(row.delta_cc || 0));
        }
      }
      const items = (profiles ?? []).map((row) => ({
        userId: row.user_id,
        nickname: row.nickname,
        avatar: row.avatar,
        frame: row.frame,
        role: row.role,
        accountStatus: row.account_status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        balance: balances.get(row.user_id) ?? 0,
        isSelf: row.user_id === user.id,
      }));
      return responseJson(req, { items, roles: [...ROLES], statuses: [...STATUSES] }, 200);
    }

    await enforceRateLimit(admin, user.id, "admin_players_write", 30, 60);
    const body = await parseJson(req);
    if (typeof body.userId !== "string" || !UUID.test(body.userId)) {
      throw new HttpError(400, "รหัสผู้ใช้ไม่ถูกต้อง");
    }
    if (body.role !== undefined && (typeof body.role !== "string" || !ROLES.has(body.role))) {
      throw new HttpError(400, "บทบาทที่ตั้งไม่ถูกต้อง");
    }
    if (body.accountStatus !== undefined && (typeof body.accountStatus !== "string" || !STATUSES.has(body.accountStatus))) {
      throw new HttpError(400, "สถานะบัญชีที่ตั้งไม่ถูกต้อง");
    }
    if (body.role === undefined && body.accountStatus === undefined) {
      throw new HttpError(400, "ไม่มีค่าที่จะแก้ไข");
    }
    const note = body.note === undefined || body.note === null ? null : String(body.note).slice(0, 200);

    const { data, error } = await admin.rpc("arcade_admin_set_player_access", {
      p_actor_id: user.id,
      p_player_id: body.userId,
      p_role: body.role ?? null,
      p_account_status: body.accountStatus ?? null,
      p_note: note,
    });
    if (error) {
      console.error("arcade_admin_set_player_access failed", error.code, error.message);
      const message = String(error.message ?? "");
      if (message.includes("last active admin")) throw new HttpError(409, "ต้องมีผู้ดูแลที่ใช้งานได้อย่างน้อยหนึ่งคนเสมอ");
      if (message.includes("own access")) throw new HttpError(403, "เปลี่ยนสิทธิ์ของตัวเองไม่ได้");
      if (message.includes("not an active admin")) throw new HttpError(403, "สิทธิ์ไม่พอ");
      if (message.includes("not found")) throw new HttpError(404, "ไม่พบผู้ใช้นี้");
      throw new HttpError(409, "อัปเดตสิทธิ์ไม่สำเร็จ");
    }
    return responseJson(req, { ok: true, result: data }, 200);
  } catch (error) { return errorResponse(req, error); }
});
