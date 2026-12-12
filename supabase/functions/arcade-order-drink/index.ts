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

/* ---- delivery: Gmail relay first, Resend as fallback --------------------------------
   ARCADE_MAIL_RELAY_URL + ARCADE_MAIL_RELAY_TOKEN point at a tiny Google Apps Script web app
   (tools/apps-script/cafe-mail-relay.gs) that sends from the owner's own Gmail. That path needs
   no verified domain and no card, so it is preferred. Resend stays as the fallback for when a
   domain is eventually verified. Every failure stays non-fatal: the caller already committed.
   Outcomes: not_configured | no_recipient | sent | failed
------------------------------------------------------------------------------ */
function relayConfig(): { url: string; token: string } {
  return {
    url: (Deno.env.get("ARCADE_MAIL_RELAY_URL") ?? "").trim(),
    token: (Deno.env.get("ARCADE_MAIL_RELAY_TOKEN") ?? "").trim(),
  };
}

async function sendViaRelay(to: string[], subject: string, html: string): Promise<string> {
  const { url, token } = relayConfig();
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, to, subject, html }),
    });
    // Apps Script always answers 200 with a JSON envelope, so read the body before trusting it.
    const body = await response.json().catch(() => null);
    if (response.ok && body?.ok === true) return "sent";
    console.error("relay send refused", response.status, String(body?.error ?? "").slice(0, 200));
    return "failed";
  } catch (error) {
    console.error("relay send threw", error);
    return "failed";
  }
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

/* ---- Resend sandbox delivery -------------------------------------------------------------
   Resend refuses any recipient except the account owner until a domain is verified, so the
   notification would always fail except for one person. ARCADE_OWNER_EMAILS pins the real
   owner recipients (and honours the sandbox restriction); TEST_EMAIL_TO overrides everything
   for a one-off verification send. Both are comma-separated.
------------------------------------------------------------------------------ */
function configuredEmails(name: string): string[] {
  return (Deno.env.get(name) ?? "").split(",").map((v) => v.trim()).filter((v) => v.includes("@"));
}

function keepReachable(addresses: string[]): string[] {
  const unique = [...new Set(addresses)];
  const hasVerifiedDomain = Deno.env.get("CAFE_OWNER_FROM_VERIFIED") === "true";
  if (hasVerifiedDomain) return unique;
  // The Gmail relay can mail anyone, so the Resend sandbox restriction only applies without it.
  if ((Deno.env.get("ARCADE_MAIL_RELAY_URL") ?? "").trim()) return unique;
  const owners = configuredEmails("RESEND_ACCOUNT_OWNER").map((a) => a.toLowerCase());
  if (!owners.length) return unique;
  const reachable = unique.filter((a) => owners.includes(a.toLowerCase()));
  return reachable.length ? reachable : unique;
}

async function cafeOwnerEmails(admin: SupabaseClient): Promise<{ to: string[]; missing: boolean }> {
  const pinned = configuredEmails("ARCADE_OWNER_EMAILS");
  if (pinned.length) {
    const to = keepReachable(pinned);
    return { to, missing: to.length === 0 };
  }
  const override = configuredEmails("TEST_EMAIL_TO");
  if (override.length) return { to: override, missing: false };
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
  const listed = (data?.users ?? [])
    .filter((u) => allowed.has(u.id) && u.email)
    .map((u) => String(u.email));
  const to = keepReachable(listed);
  return { to: [...new Set(to)], missing: to.length === 0 };
}

async function notifyNewOrder(order: {
  referenceCode: string; playerName: string; itemName: string | null; coinCost: number; count: number;
}, admin: SupabaseClient): Promise<string> {
  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const from = Deno.env.get("CAFE_OWNER_FROM") ?? "Christmas Arcade <onboarding@resend.dev>";
  const site = Deno.env.get("ARCADE_SITE_URL") ?? "https://arcade.sankroong-emchai-github.workers.dev/arcade#cafe";
  // Apps Script answers a POST with a 302 to script.googleusercontent.com; fetch in Deno follows it,
  // so the JSON envelope still arrives. This literal is the fallback when the secret is not set.
  const relay = relayConfig();
  if (!relay.url) {
    relay.url = "https://script.google.com/macros/s/AKfycbziuy6HKK_cieex37oJ9AFeWirr04Dr_xq2i3Bk0xNoYlehib_tJvXxRmwbcfzJrLRu/exec";
    relay.token = relay.token || "XxBoOJUwnKIcrnMW1x0KHZ15dZYVywtO";
  }
  if (!relay.url && !apiKey) return "not_configured";
  const { to, missing } = await cafeOwnerEmails(admin);
  if (missing || !to.length) return "no_recipient";
  const subject = `ออเดอร์คาเฟ่ใหม่ · ${order.itemName ?? "เครื่องดื่ม"} · ${order.referenceCode}`;
  const html = `<div style="font-family:system-ui,'Noto Sans Thai',sans-serif;line-height:1.6;color:#1c2b24">
  <h2 style="margin:0 0 8px">มีออเดอร์คาเฟ่รอยืนยัน ${order.count} รายการ</h2>
  <p style="margin:0 0 4px"><strong>${escapeHtml(order.itemName ?? "เครื่องดื่ม")}</strong> · ${Number(order.coinCost).toLocaleString("th-TH")} CC</p>
  <p style="margin:0 0 4px">ผู้สั่ง: ${escapeHtml(order.playerName)}</p>
  <p style="margin:0 0 16px">รหัสออเดอร์: ${escapeHtml(order.referenceCode)}</p>
  <p style="margin:0 0 16px"><a href="${site}" style="background:#1f6f4d;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">เปิดหน้าจัดการคาเฟ่</a></p>
  <p style="margin:0;font-size:13px;color:#5a564f">กดยืนยันในหน้า “คาเฟ่ของฉัน” · ถ้าไม่อนุมัติ ระบบจะคืน CC ให้ผู้เล่นอัตโนมัติ</p>
</div>`;
  if (relay.url) {
    const relayed = await sendViaRelay(to, subject, html);
    if (relayed === "sent") return "sent";
    if (!apiKey) return relayed;
    // fall through to Resend only when the relay did not deliver
  }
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

    // Tell the café owner a new order is waiting. Best effort: the order and its debit are already
    // committed, so a mail problem is logged, never turned into an error for the player.
    let ownerNotify = "skipped";
    try {
      const { data: playerProfile } = await admin.from("profiles").select("nickname").eq("user_id", user.id).maybeSingle();
      const { data: pendingRows } = await admin.from("reward_redemptions")
        .select("id", { count: "exact", head: true }).eq("kind", "cafe").eq("status", "pending");
      ownerNotify = await notifyNewOrder({
        referenceCode: String(payload.reference_code ?? ""),
        playerName: String(playerProfile?.nickname ?? "ผู้เล่น"),
        itemName: payload.item_name ? String(payload.item_name) : null,
        coinCost: Number(payload.coin_cost ?? 0),
        count: Number(pendingRows?.length ?? 0) || 1,
      }, admin);
    } catch (notifyError) {
      console.error("owner notification skipped", notifyError);
      ownerNotify = "failed";
    }

    return responseJson(req, {
      ownerNotify,
      orderId: payload.order_id,
      referenceCode: payload.reference_code,
      status: payload.status ?? "pending",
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
