// Café drink orders. Same auth/rate-limit/idempotency machinery as arcade-redeem-reward, but the
// café allows repeat purchases, so it calls arcade_order_drink (which excludes café rows from the
// one-per-reward unique index) instead of arcade_redeem_reward.
import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";
const URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("ARCADE_ALLOWED_ORIGIN") ?? "*").split(",").map(x => x.trim()).filter(Boolean);

// Same origin matcher as arcade-start-session: exact strings, "*", or scheme-bound host wildcards.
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
function preflight(req: Request): Response { return responseJson(req, { ok: true }); }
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
async function rateLimit(admin: SupabaseClient, id: string, action: string, limit: number, seconds: number): Promise<void> {
  const { data, error } = await admin.rpc("arcade_consume_rate_limit", { p_player_id: id, p_action: action, p_limit: limit, p_window_seconds: seconds });
  if (error) throw new HttpError(503, "ระบบยังไม่พร้อม โปรดลองอีกครั้งภายหลัง");
  if (data !== true) throw new HttpError(429, "ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่");
}
function idempotencyKey(req: Request, body: Record<string, unknown>): string {
  const key = req.headers.get("idempotency-key") ?? body.idempotencyKey;
  if (typeof key !== "string" || key.length < 8 || key.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(key)) throw new HttpError(400, "ไม่พบรหัสคำขอที่ถูกต้อง");
  return key;
}
function errorResponse(req: Request, error: unknown): Response {
  if (error instanceof HttpError) return responseJson(req, { error: error.message }, error.status);
  console.error("Unhandled Arcade Edge Function error", error);
  return responseJson(req, { error: "ระบบขัดข้องชั่วคราว โปรดลองอีกครั้งภายหลัง" }, 500);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight(req);
  if (req.method !== "POST") return responseJson(req, { error: "รองรับเฉพาะคำขอ POST" }, 405);
  try {
    const { user, admin } = await requirePlayer(req);
    const body = await parseJson(req);

    // GET-style read for the streak board: cups today, streak, stamps and today's secret cup.
    if (body.action === "cafe-status") {
      await rateLimit(admin, user.id, "cafe_status", 40, 60);
      const { data: status, error: se } = await admin.rpc("arcade_cafe_status", { p_player_id: user.id });
      if (se) {
        console.error("arcade_cafe_status RPC failed", se.code, se.message);
        throw new HttpError(503, "ระบบคาเฟ่ยังไม่พร้อม โปรดลองอีกครั้งภายหลัง");
      }
      const st = (status ?? {}) as Record<string, unknown>;
      return responseJson(req, {
        cupsToday: st.cups_today ?? 0,
        cupsTotal: st.cups_total ?? 0,
        streakDays: st.streak_days ?? 0,
        firstCupToday: st.first_cup_today === true,
        secretItemId: st.secret_item_id ?? null,
        stampThreshold: st.stamp_threshold ?? 10,
        stampsToFree: st.stamps_to_free ?? 0,
        balance: (await admin.from("coin_transactions").select("delta_cc").eq("player_id", user.id).limit(1000)).data
          ?.reduce((sum, row) => sum + Number(row.delta_cc ?? 0), 0) ?? 0,
      });
    }

    // A café order is a small, repeatable purchase: allow a few per minute but not a flood.
    await rateLimit(admin, user.id, "order_drink", 12, 60);
    const itemId = body.menuItemId ?? body.itemId;
    if (typeof itemId !== "string" || !UUID.test(itemId)) throw new HttpError(400, "รหัสเมนูไม่ถูกต้อง");
    const key = idempotencyKey(req, body);
    // Balance and price are read inside the RPC under a row lock; the browser never sends a price.
    const { data, error } = await admin.rpc("arcade_order_drink", {
      p_player_id: user.id,
      p_menu_item_id: itemId,
      p_idempotency_key: key,
    });
    if (error) {
      console.error("arcade_order_drink RPC failed", error.code, error.message);
      const message = String(error.message ?? "");
      if (message.includes("Insufficient Christmas Coins")) throw new HttpError(402, "CC ไม่พอสำหรับเมนูนี้");
      if (message.includes("unavailable")) throw new HttpError(409, "เมนูนี้ปิดชั่วคราว");
      if (message.includes("not eligible")) throw new HttpError(403, "บัญชีนี้ยังสั่งเครื่องดื่มไม่ได้");
      if (message.includes("Idempotency key conflict")) throw new HttpError(409, "คำขอนี้ถูกใช้กับเมนูอื่นแล้ว");
      throw new HttpError(409, "สั่งเครื่องดื่มไม่สำเร็จ กรุณาลองใหม่");
    }
    const payload = (data ?? {}) as Record<string, unknown>;
    return responseJson(req, {
      orderId: payload.order_id,
      referenceCode: payload.reference_code,
      status: payload.status ?? "approved",
      coinCost: payload.coin_cost,
      balance: payload.balance,
      itemName: payload.item_name ?? null,
      replayed: payload.replayed === true,
      streakBonus: payload.streak_bonus ?? 0,
      tipCc: payload.tip_cc ?? 0,
      stamp: payload.stamp ?? 0,
      stampFull: payload.stamp_full === true,
      cupsTotal: payload.cups_total ?? 0,
      firstCupToday: payload.first_cup_today === true,
      streakDays: payload.streak_days ?? 0,
    }, 201);
  } catch (error) { return errorResponse(req, error); }
});
