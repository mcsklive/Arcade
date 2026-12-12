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




/* ---- owner notification ----------------------------------------------------------------
   The owner asked for an email whenever a new order lands. Email is best effort: the order is
   already in the database, so a mail failure must never surface as a failed order. The provider
   key lives in Edge Function secrets (RESEND_API_KEY); when it is absent the function simply skips
   sending and says so, so the in-app queue stays the source of truth.
   Recipients are the owner accounts (a cafe_owner or admin) whose email is already confirmed.
------------------------------------------------------------------------------ */
const RESEND_ENDPOINT = "https://api.resend.com";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] ?? ch));
}

async function cafeOwnerEmails(admin: SupabaseClient): Promise<{ to: string[]; missing: boolean }> {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) {
    console.error("owner email lookup failed", error.message);
    return { to: [], missing: true };
  }
  const ids = (data?.users ?? [])
    .filter((u) => Boolean(u.email) && Boolean(u.email_confirmed_at))
    .map((u) => u.id);
  if (!ids.length) return { to: [], missing: true };
  const { data: profiles } = await admin.from("profiles")
    .select("user_id,role,account_status").in("user_id", ids);
  const allowed = new Set((profiles ?? [])
    .filter((row) => row.account_status === "active" && ["admin", "cafe_owner"].includes(row.role))
    .map((row) => row.user_id));
  const to = (data?.users ?? [])
    .filter((u) => allowed.has(u.id) && u.email)
    .map((u) => String(u.email));
  return { to: [...new Set(to)], missing: to.length === 0 };
}

async function notifyNewOrder(order: {
  referenceCode: string; playerName: string; itemName: string | null; coinCost: number; count: number;
}, admin: SupabaseClient, options: { test?: boolean; requestedBy?: string } = {}): Promise<string> {
  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const from = Deno.env.get("CAFE_OWNER_FROM") ?? "Christmas Arcade <onboarding@resend.dev>";
  const site = Deno.env.get("ARCADE_SITE_URL") ?? "https://arcade.sankroong-emchai-github.workers.dev/arcade#cafe";
  if (!apiKey) return "not_configured";
  const { to, missing } = await cafeOwnerEmails(admin);
  if (missing || !to.length) return "no_recipient";
  const subject = options.test
    ? "ทดสอบการแจ้งเตือน · Christmas Arcade Café"
    : `ออเดอร์คาเฟ่ใหม่ · ${order.itemName ?? "เครื่องดื่ม"} · ${order.referenceCode}`;
  const html = options.test
    ? `<div style="font-family:system-ui,'Noto Sans Thai',sans-serif;line-height:1.6;color:#1c2b24">
  <h2 style="margin:0 0 8px">อีเมลแจ้งเตือนทำงานแล้ว</h2>
  <p style="margin:0 0 8px">นี่คือข้อความทดสอบจากหน้า “คาเฟ่ของฉัน” ของ Christmas Office Arcade</p>
  <p style="margin:0 0 8px">เมื่อมีผู้เล่นสั่งเครื่องดื่ม คุณจะได้รับอีเมลแบบเดียวกับฉบับนี้ พร้อมชื่อเมนู รหัสออเดอร์ และปุ่มเปิดหน้าจัดการ</p>
  <p style="margin:0 0 16px"><a href="${site}" style="background:#1f6f4d;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">เปิดหน้าจัดการคาเฟ่</a></p>
  <p style="margin:0;font-size:13px;color:#5a564f">ผู้ขอทดสอบ: ${escapeHtml(options.requestedBy ?? "ผู้ดูแล")} · ส่งถึงเจ้าของคาเฟ่และผู้ดูแลที่อีเมลยืนยันแล้ว</p>
</div>`
    : `<div style="font-family:system-ui,'Noto Sans Thai',sans-serif;line-height:1.6;color:#1c2b24">
  <h2 style="margin:0 0 8px">มีออเดอร์คาเฟ่รอยืนยัน ${order.count} รายการ</h2>
  <p style="margin:0 0 4px"><strong>${escapeHtml(order.itemName ?? "เครื่องดื่ม")}</strong> · ${Number(order.coinCost).toLocaleString("th-TH")} CC</p>
  <p style="margin:0 0 4px">ผู้สั่ง: ${escapeHtml(order.playerName)}</p>
  <p style="margin:0 0 16px">รหัสออเดอร์: ${escapeHtml(order.referenceCode)}</p>
  <p style="margin:0 0 16px"><a href="${site}" style="background:#1f6f4d;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">เปิดหน้าจัดการคาเฟ่</a></p>
  <p style="margin:0;font-size:13px;color:#5a564f">กดยืนยันในหน้า “คาเฟ่ของฉัน” · ถ้าไม่อนุมัติ ระบบจะคืน CC ให้ผู้เล่นอัตโนมัติ</p>
</div>`;
  try {
    const response = await fetch(`${RESEND_ENDPOINT}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html }),
    });
    if (!response.ok) {
      const text = await response.text();
      console.error("resend send failed", response.status, text.slice(0, 300));
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error("resend send threw", error);
    return "failed";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CATEGORIES = new Set(["coffee", "tea", "cocoa", "other"]);
const ICONS = new Set(["cup", "latte", "tea", "cocoa"]);
const DECISIONS = new Set(["confirm", "reject"]);

/* Café owner surface (2026-12-11). Two roles may use it: `cafe_owner` and `admin`.
   GET  -> { role, pending, orders, menu }            — everything the owner page needs
   POST -> { action: "order", orderId, decision }     — confirm / reject (reject refunds, in SQL)
        -> { action: "item", item: {...} }            — create or update a menu item
   All money and role rules live in Postgres (arcade_cafe_resolve_order, arcade_cafe_save_item);
   this function only authenticates the caller, shapes the payload and sends the notification. */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight(req);
  if (req.method !== "GET" && req.method !== "POST") {
    return responseJson(req, { error: "รับเฉพาะ GET หรือ POST" }, 405);
  }
  try {
    const { user, admin } = await requirePlayer(req);
    const { data: me, error: meError } = await admin.from("profiles").select("role,nickname").eq("user_id", user.id).maybeSingle();
    if (meError) {
      console.error("cafe owner role lookup failed", meError.code);
      throw new HttpError(503, "ระบบโปรไฟล์ยังไม่พร้อม");
    }
    if (!me || !["admin", "cafe_owner"].includes(me.role)) {
      throw new HttpError(403, "หน้านี้สำหรับเจ้าของคาเฟ่เท่านั้น");
    }

    if (req.method === "GET") {
      await enforceRateLimit(admin, user.id, "cafe_owner_read", 120, 60);
      const { data: orders, error: oe } = await admin.from("reward_redemptions")
        .select("id,reference_code,player_id,coin_cost,status,requested_at,resolved_at,menu_item_id,admin_note")
        .eq("kind", "cafe")
        .order("requested_at", { ascending: false })
        .limit(80);
      if (oe) {
        console.error("cafe orders read failed", oe.code);
        throw new HttpError(503, "อ่านออเดอร์ไม่สำเร็จ");
      }
      const { data: menu, error: me2 } = await admin.from("arcade_menu_items")
        .select("id,slug,name_th,description_th,price_cc,category,icon_key,is_enabled,sort_order,is_secret,streak_bonus_cc,tip_ratio,updated_at")
        .order("sort_order", { ascending: true }).limit(200);
      if (me2) {
        console.error("cafe menu read failed", me2.code);
        throw new HttpError(503, "อ่านเมนูไม่สำเร็จ");
      }
      // Nicknames for the order list come from the server; clients cannot read other profiles.
      const ids = [...new Set(((orders ?? []).map((row) => row.player_id)).filter(Boolean))];
      const names = new Map<string, string>();
      if (ids.length) {
        const { data: profiles } = await admin.from("profiles").select("user_id,nickname,avatar").in("user_id", ids);
        for (const row of profiles ?? []) names.set(row.user_id, row.nickname);
      }
      const items = (orders ?? []).map((row) => ({
        id: row.id,
        referenceCode: row.reference_code,
        playerId: row.player_id,
        playerName: names.get(row.player_id) ?? "ผู้เล่น",
        itemName: row.admin_note,
        menuItemId: row.menu_item_id,
        coinCost: row.coin_cost,
        status: row.status,
        requestedAt: row.requested_at,
        resolvedAt: row.resolved_at,
      }));
      return responseJson(req, {
        role: me.role,
        pending: items.filter((row) => row.status === "pending").length,
        orders: items,
        menu: menu ?? [],
        emailEnabled: Boolean(Deno.env.get("RESEND_API_KEY")),
      }, 200);
    }

    const body = await parseJson(req);
    const action = String(body.action ?? "");

    // Lets the owner prove the email path works without waiting for a player to order.
    if (action === "notify-test") {
      await enforceRateLimit(admin, user.id, "cafe_owner_notify_test", 3, 3600);
      const outcome = await notifyNewOrder({
        referenceCode: "TEST-" + new Date().toISOString().slice(11, 19).replace(/:/g, ""),
        playerName: me.nickname ?? "ผู้เล่นตัวอย่าง",
        itemName: "ลาเต้ร้อน (ตัวอย่าง)",
        coinCost: 30,
        count: 1,
      }, admin, { test: true, requestedBy: me.nickname ?? "ผู้ดูแล" });
      return responseJson(req, { ownerNotify: outcome, ok: outcome === "sent" }, 200);
    }

    if (action === "order") {
      await enforceRateLimit(admin, user.id, "cafe_owner_decision", 60, 60);
      if (typeof body.orderId !== "string" || !UUID.test(body.orderId)) {
        throw new HttpError(400, "รหัสออเดอร์ไม่ถูกต้อง");
      }
      if (typeof body.decision !== "string" || !DECISIONS.has(body.decision)) {
        throw new HttpError(400, "คำสั่งที่ส่งมาไม่ถูกต้อง");
      }
      const { data, error } = await admin.rpc("arcade_cafe_resolve_order", {
        p_actor_id: user.id,
        p_order_id: body.orderId,
        p_decision: body.decision,
      });
      if (error) {
        console.error("arcade_cafe_resolve_order failed", error.code, error.message);
        const message = String(error.message ?? "");
        if (message.includes("already resolved")) throw new HttpError(409, "ออเดอร์นี้ถูกจัดการไปแล้ว");
        if (message.includes("not found")) throw new HttpError(404, "ไม่พบออเดอร์นี้");
        if (message.includes("not a cafe manager")) throw new HttpError(403, "สิทธิ์ไม่พอ");
        throw new HttpError(409, "อัปเดตออเดอร์ไม่สำเร็จ");
      }
      return responseJson(req, { ok: true, result: data }, 200);
    }

    if (action === "item") {
      await enforceRateLimit(admin, user.id, "cafe_owner_menu", 40, 60);
      const item = body.item;
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new HttpError(400, "ไม่พบข้อมูลเมนู");
      }
      const record = item as Record<string, unknown>;
      if (record.id !== undefined && record.id !== null && (typeof record.id !== "string" || !UUID.test(record.id))) {
        throw new HttpError(400, "รหัสเมนูไม่ถูกต้อง");
      }
      const asInt = (value: unknown, fallback: number): number => {
        const n = Number(value);
        return Number.isFinite(n) ? Math.trunc(n) : fallback;
      };
      const clean = {
        id: record.id ?? null,
        name_th: String(record.name_th ?? "").slice(0, 40),
        description_th: String(record.description_th ?? "").slice(0, 160),
        price_cc: asInt(record.price_cc, -1),
        category: CATEGORIES.has(String(record.category)) ? String(record.category) : "coffee",
        icon_key: ICONS.has(String(record.icon_key)) ? String(record.icon_key) : "cup",
        is_enabled: record.is_enabled !== false,
        sort_order: asInt(record.sort_order, 100),
        is_secret: record.is_secret === true,
        streak_bonus_cc: asInt(record.streak_bonus_cc, 0),
        tip_ratio: Number(record.tip_ratio ?? 0.1),
        slug: record.slug ? String(record.slug).slice(0, 40) : "",
      };
      if (clean.name_th.trim().length < 2) throw new HttpError(400, "ชื่อเมนูต้องมีอย่างน้อย 2 ตัวอักษร");
      if (clean.price_cc < 0 || clean.price_cc > 999) throw new HttpError(400, "ราคาต้องอยู่ระหว่าง 0–999 CC");
      if (!Number.isFinite(clean.tip_ratio) || clean.tip_ratio < 0 || clean.tip_ratio > 0.5) {
        throw new HttpError(400, "สัดส่วนทิปต้องอยู่ระหว่าง 0–0.5");
      }
      const { data, error } = await admin.rpc("arcade_cafe_save_item", {
        p_actor_id: user.id,
        p_item: clean,
      });
      if (error) {
        console.error("arcade_cafe_save_item failed", error.code, error.message);
        const message = String(error.message ?? "");
        if (message.includes("not a cafe manager")) throw new HttpError(403, "สิทธิ์ไม่พอ");
        if (message.includes("not found")) throw new HttpError(404, "ไม่พบเมนูนี้");
        if (message.includes("invalid")) throw new HttpError(400, "ข้อมูลเมนูไม่ถูกต้อง");
        if (message.includes("duplicate") || error.code === "23505") throw new HttpError(409, "ชื่อหรือรหัสเมนูซ้ำกับรายการที่มีอยู่");
        throw new HttpError(409, "บันทึกเมนูไม่สำเร็จ");
      }
      return responseJson(req, { ok: true, item: data }, 200);
    }

    throw new HttpError(400, "ไม่รู้จักคำขอนี้");
  } catch (error) { return errorResponse(req, error); }
});
