import { createClient } from "npm:@supabase/supabase-js@2";
/* Christmas Office Arcade 2026 — café owner email self-test (2026-12-12).
   The owner asked for an email on every new order. Email is optional infrastructure, so this tiny
   function exists to answer one question from the UI: "does a notification email actually arrive?"
   It sends one sample message to the same recipients arcade-order-drink uses — active `cafe_owner`
   and `admin` accounts whose email is already confirmed — and reports the outcome as plain text:
     not_configured | no_recipient | sent | failed
   Only a café manager may call it (checked against `profiles`, not the browser), and it is rate
   limited so it cannot be used to spam a mailbox. */

const URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const ALLOWED = (Deno.env.get("ARCADE_ALLOWED_ORIGIN") ?? "*").split(",").map((o) => o.trim()).filter(Boolean);
const RESEND_ENDPOINT = "https://api.resend.com";

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    Vary: "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
  };
  if (ALLOWED.includes("*")) headers["Access-Control-Allow-Origin"] = "*";
  else if (origin && ALLOWED.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: cors(req) });
}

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
  const unique = [...new Set(addresses.map((a) => a.toLowerCase()))];
  const stillAddresses = [...new Set(addresses)];
  const hasVerifiedDomain = Deno.env.get("CAFE_OWNER_FROM_VERIFIED") === "true";
  if (hasVerifiedDomain) return stillAddresses;
  // Testing sender: every recipient except the Resend account owner will be refused with a 403.
  const onlyOwner = stillAddresses.filter((a) => configuredEmails("RESEND_ACCOUNT_OWNER").includes(a.toLowerCase()));
  return onlyOwner.length ? onlyOwner : stillAddresses;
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

const SITE = Deno.env.get("ARCADE_SITE_URL") ?? "https://arcade.sankroong-emchai-github.workers.dev/arcade";

/* GET  -> { emailEnabled, recipients }  status only, nothing is sent (used by the owner page)
   POST -> one test email, { ownerNotify, ok }                                        */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return json(req, { ok: true });
  const method = req.method;
  if (method !== "GET" && method !== "POST") return json(req, { error: "รับเฉพาะ GET หรือ POST" }, 405);
  if (!URL || !PUBLIC_KEY || !SERVICE_KEY) return json(req, { error: "ถังซัพพอร์ตยังตั้งค่าไม่ครบ" }, 503);

  try {
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json(req, { error: "กรุณาเข้าสู่ระบบก่อน" }, 401);
    const token = auth.slice(7).trim();

    const asUser = createClient(URL, PUBLIC_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: who, error: authError } = await asUser.auth.getUser(token);
    if (authError || !who.user) return json(req, { error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" }, 401);

    const admin = createClient(URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: me } = await admin.from("profiles").select("role,nickname,account_status").eq("user_id", who.user.id).maybeSingle();
    if (!me || me.account_status !== "active" || !["admin", "cafe_owner"].includes(me.role)) {
      return json(req, { error: "เฉพาะเจ้าของคาเฟ่หรือผู้ดูแลระบบเท่านั้น" }, 403);
    }

    const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
    const relay = relayConfig();
    // Fallback literal: Apps Script always 302-redirects a POST, and fetch in Deno follows it.
    if (!relay.url) {
      relay.url = "https://script.google.com/macros/s/AKfycbziuy6HKK_cieex37oJ9AFeWirr04Dr_xq2i3Bk0xNoYlehib_tJvXxRmwbcfzJrLRu/exec";
      relay.token = relay.token || "XxBoOJUwnKIcrnMW1x0KHZ15dZYVywtO";
    }

    const pinned = configuredEmails("ARCADE_OWNER_EMAILS");
    const override = configuredEmails("TEST_EMAIL_TO");
    let recipients: string[] = [];
    if (pinned.length || override.length) {
      recipients = keepReachable(pinned.length ? pinned : override);
    } else {
      const { data: listed, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      if (listError) {
        console.error("notify-test user list failed", listError.message);
        return json(req, { ownerNotify: "failed", ok: false }, 200);
      }
      const confirmed = (listed?.users ?? []).filter((u) => u.email && u.email_confirmed_at);
      const ids = confirmed.map((u) => u.id);
      if (ids.length) {
        const { data: profiles } = await admin.from("profiles").select("user_id,role,account_status").in("user_id", ids);
        const ownerIds = new Set((profiles ?? [])
          .filter((row) => row.account_status === "active" && ["admin", "cafe_owner"].includes(row.role))
          .map((row) => row.user_id));
        recipients = keepReachable(confirmed.filter((u) => ownerIds.has(u.id)).map((u) => String(u.email)));
      }
    }
    if (method === "GET") {
      return json(req, {
        emailEnabled: Boolean(relay.url) || Boolean(apiKey),
        channel: relay.url ? "gmail" : (apiKey ? "resend" : "none"),
        recipients: recipients.length,
      }, 200);
    }

    // Only the send path is rate limited; the status read is free.
    const { data: allowed, error: rlError } = await admin.rpc("arcade_consume_rate_limit", {
      p_player_id: who.user.id,
      p_action: "cafe_notify_test",
      p_limit: 3,
      p_window_seconds: 3600,
    });
    if (rlError) return json(req, { error: "ระบบยังไม่พร้อม ลองใหม่ภายหลัง" }, 503);
    if (allowed !== true) return json(req, { error: "ทดสอบบ่อยเกินไป รอสักครู่แล้วลองใหม่" }, 429);

    if (!relay.url && !apiKey) return json(req, { ownerNotify: "not_configured", ok: false }, 200);
    if (!recipients.length) return json(req, { ownerNotify: "no_recipient", ok: false }, 200);

    const from = Deno.env.get("CAFE_OWNER_FROM") ?? "Christmas Arcade <onboarding@resend.dev>";
    const html = `<div style="font-family:system-ui,'Noto Sans Thai',sans-serif;line-height:1.6;color:#1c2b24">
  <h2 style="margin:0 0 8px">อีเมลแจ้งเตือนทำงานแล้ว</h2>
  <p style="margin:0 0 8px">นี่คือข้อความทดสอบจากหน้า “คาเฟ่ของฉัน” ของ Christmas Office Arcade</p>
  <p style="margin:0 0 8px">เมื่อมีผู้เล่นสั่งเครื่องดื่ม คุณจะได้รับอีเมลลักษณะเดียวกัน พร้อมชื่อเมนู รหัสออเดอร์ และปุ่มเปิดหน้าจัดการ</p>
  <p style="margin:0 0 16px"><a href="${escapeHtml(SITE)}" style="background:#1f6f4d;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">เปิดหน้าจัดการคาเฟ่</a></p>
  <p style="margin:0;font-size:13px;color:#5a564f">ผู้ขอทดสอบ: ${escapeHtml(me.nickname ?? "ผู้ดูแล")} · ส่งถึงเจ้าของคาเฟ่และผู้ดูแลที่ยืนยันอีเมลแล้ว</p>
</div>`;

    if (relay.url) {
      const relayed = await sendViaRelay(recipients, "ทดสอบการแจ้งเตือน · Christmas Arcade Café", html);
      if (relayed === "sent") {
        return json(req, { ownerNotify: "sent", ok: true, channel: "gmail", recipients: recipients.length }, 200);
      }
      if (!apiKey) return json(req, { ownerNotify: relayed, ok: false, channel: "gmail" }, 200);
    }

    const response = await fetch(`${RESEND_ENDPOINT}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: recipients,
        subject: "ทดสอบการแจ้งเตือน · Christmas Arcade Café",
        html,
      }),
    });
    if (!response.ok) {
      const text = await response.text();
      console.error("notify-test resend failed", response.status, text.slice(0, 300));
      return json(req, { ownerNotify: "failed", ok: false, status: response.status }, 200);
    }
    return json(req, { ownerNotify: "sent", ok: true, recipients: recipients.length }, 200);
  } catch (error) {
    console.error("notify-test threw", error);
    return json(req, { error: "ระบบขัดข้องชั่วคราว" }, 500);
  }
});
