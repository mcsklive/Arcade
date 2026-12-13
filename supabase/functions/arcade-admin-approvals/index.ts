import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
/* Christmas Office Arcade 2026 — admin approval for new accounts (2026-12-13).
   Request: the admin approves a new signup so the player never has to click a confirmation link.

   How that works here: `mailer_autoconfirm` stays OFF (nobody can sign in with an unverified
   address), and this function is the only way an unverified account becomes usable. An admin sees
   the pending list, checks the address, and approves — which marks the email confirmed in
   `auth.users` (service role) and audits the decision.

     GET  -> { items, autoApprove, counts: { pending, rejected } }
     GET ?view=history[&limit=200] -> { items: [{ id, action, email, note, actor, createdAt }] }
     GET ?view=signups[&limit=200] -> { items: [{ userId, email, nickname, createdAt }] }  (admin alerts)
     POST -> { action: "approve", userId }            confirm the address (+ optional queue drain)
          -> { action: "deny",    userId, note?, deleteAccount? }
          -> { action: "policy",  autoApprove: bool }  optional: approve new signups automatically

   Notes that matter:
   * Pending accounts are discovered by walking every page of auth.users, not just page 1 — with a
     single page, the 201st account could never be approved.
   * `deny` really denies: it drops the account (default) so the address can sign up again cleanly,
     or falls back to marking it rejected when a delete is refused.
   * The player is emailed when approved; email is best effort and never fails the approval.
   * autoApprove is deliberately off by default: with it on, any stranger who signs up gets in.
*/

const URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("ARCADE_ALLOWED_ORIGIN") ?? "*").split(",").map((x) => x.trim()).filter(Boolean);
const RESEND_ENDPOINT = "https://api.resend.com";
const SITE = Deno.env.get("ARCADE_SITE_URL") ?? "https://arcade.sankroong-emchai-github.workers.dev/arcade#home";

function originAllowed(origin: string): boolean {
  if (!origin) return false;
  const target = origin.toLowerCase();
  for (const raw of ALLOWED_ORIGINS) {
    const pattern = raw.toLowerCase();
    if (pattern === "*") return true;
    if (!pattern.includes("*") && pattern === target) return true;
    if (pattern.includes("*") && target.startsWith(pattern.slice(0, pattern.indexOf("*")))) return true;
  }
  return false;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function responseJson(req: Request, body: unknown, status = 200): Response {
  const origin = req.headers.get("origin") ?? "";
  const allowAll = ALLOWED_ORIGINS.includes("*");
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", Vary: "Origin" });
  if (allowAll) headers.set("Access-Control-Allow-Origin", "*");
  else if (originAllowed(origin)) headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Max-Age", "600");
  return new Response(JSON.stringify(body), { status, headers });
}

async function parseJson(req: Request): Promise<Record<string, unknown>> {
  let value: unknown;
  try {
    value = JSON.parse(await req.text());
  } catch {
    throw new HttpError(400, "รูปแบบคำขอไม่ถูกต้อง");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "รูปแบบคำขอไม่ถูกต้อง");
  return value as Record<string, unknown>;
}

function errorResponse(req: Request, error: unknown): Response {
  if (error instanceof HttpError) return responseJson(req, { error: error.message }, error.status);
  console.error("pending-approvals failed", error);
  return responseJson(req, { error: "ระบบขัดข้องชั่วคราว โปรดลองอีกครั้งภายหลัง" }, 500);
}

function iso(value: unknown): string | null {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] ?? ch));
}

/* ---- delivery: Gmail relay first, Resend as fallback -----------------------------------
   The relay is a small Apps Script that runs in the owner's Gmail (free, no domain), so it is
   preferred; Resend is the fallback. A failure here must never fail the approval itself.
-------------------------------------------------------------------------------------------- */
async function sendMail(to: string[], subject: string, html: string): Promise<string> {
  const recipients = [...new Set(to.map((a) => a.trim()).filter((a) => a.includes("@")))];
  if (!recipients.length) return "skipped";
  const relayUrl = (Deno.env.get("ARCADE_MAIL_RELAY_URL") ?? "").trim();
  const relayToken = (Deno.env.get("ARCADE_MAIL_RELAY_TOKEN") ?? "").trim();
  if (relayUrl) {
    try {
      const response = await fetch(relayUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: relayToken, to: recipients, subject, html }),
      });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.ok === true) return "sent";
      console.error("relay refused", response.status, String(body?.error ?? "").slice(0, 200));
    } catch (error) {
      console.error("relay threw", error);
    }
  }
  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  if (!apiKey) return "failed";
  const from = Deno.env.get("CAFE_OWNER_FROM") ?? "Christmas Arcade <onboarding@resend.dev>";
  try {
    const response = await fetch(`${RESEND_ENDPOINT}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "User-Agent": "curl/8.7.1" },
      body: JSON.stringify({ from, to: recipients, subject, html }),
    });
    if (response.ok) return "sent";
    console.error("resend refused", response.status, (await response.text()).slice(0, 300));
    return "failed";
  } catch (error) {
    console.error("resend threw", error);
    return "failed";
  }
}

/* ---- rate limit: the admin token is powerful, so it gets the same budget as the players panel */
async function enforceAdminRateLimit(admin: SupabaseClient, adminId: string): Promise<void> {
  const { data, error } = await admin.rpc("arcade_consume_rate_limit", {
    p_player_id: adminId,
    p_action: "admin_approvals",
    p_limit: 60,
    p_window_seconds: 60,
  });
  if (error) {
    console.error("rate-limit RPC failed", error.code);
    throw new HttpError(503, "ระบบยังไม่พร้อม โปรดลองอีกครั้งภายหลัง");
  }
  if (data !== true) throw new HttpError(429, "ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return responseJson(req, { ok: true });
  if (req.method !== "GET" && req.method !== "POST") return responseJson(req, { error: "รับเฉพาะ GET หรือ POST" }, 405);
  if (!URL || !PUBLIC_KEY || !SERVICE_KEY) return responseJson(req, { error: "ยังตั้งค่าคีย์ไม่ครบ" }, 503);

  try {
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return responseJson(req, { error: "กรุณาเข้าสู่ระบบก่อน" }, 401);
    const token = auth.slice(7).trim();

    const asUser = createClient(URL, PUBLIC_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: who, error: authError } = await asUser.auth.getUser(token);
    if (authError || !who.user) return responseJson(req, { error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" }, 401);

    const admin = createClient(URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: me } = await admin.from("profiles").select("role,account_status,nickname").eq("user_id", who.user.id).maybeSingle();
    if (!me || me.account_status !== "active" || me.role !== "admin") {
      return responseJson(req, { error: "เฉพาะผู้ดูแลระบบเท่านั้น" }, 403);
    }

    /* Every page of auth.users. GoTrue caps a page at 1000; stop on the first short page. */
    async function allUsers() {
      const users = [];
      for (let page = 1; page <= 20; page += 1) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw new HttpError(503, "อ่านรายชื่อบัญชีไม่สำเร็จ");
        const batch = data?.users ?? [];
        users.push(...batch);
        if (batch.length < 1000) break;
      }
      return users;
    }

    async function pendingItems() {
      const pending = (await allUsers()).filter((u) => !u.email_confirmed_at && Boolean(u.email));
      const ids = pending.map((u) => u.id);
      const names = new Map<string, string | null>();
      if (ids.length) {
        const { data: profiles } = await admin.from("profiles").select("user_id,nickname").in("user_id", ids);
        for (const row of profiles ?? []) names.set(row.user_id, row.nickname);
      }
      // A denied account is "rejected"; deleting it leaves no row behind, so this only marks denials
      // that could not be deleted (see deny below).
      const rejections = new Map<string, string>();
      if (ids.length) {
        const { data: denied } = await admin
          .from("admin_audit_logs")
          .select("entity_id,created_at")
          .eq("action", "signup_approval_denied")
          .in("entity_id", ids)
          .order("created_at", { ascending: false });
        for (const row of denied ?? []) {
          if (row.entity_id && !rejections.has(row.entity_id)) rejections.set(row.entity_id, String(row.created_at));
        }
      }
      return pending.map((u) => ({
        userId: u.id,
        email: u.email ?? "",
        nickname: names.get(u.id) ?? null,
        createdAt: iso(u.created_at),
        lastSignInAt: iso(u.last_sign_in_at),
        emailConfirmed: Boolean(u.email_confirmed_at),
        rejectedAt: iso(rejections.get(u.id) ?? null),
      }));
    }

    async function autoApproveFlag(): Promise<boolean> {
      const { data } = await admin.from("arcade_admin_settings").select("value").eq("key", "auto_approve_signups").maybeSingle();
      return String(data?.value ?? "false") === "true";
    }

    async function historyItems(limit: number) {
      const { data, error } = await admin
        .from("admin_audit_logs")
        .select("id,action,entity_id,details,created_at,actor_id")
        .in("action", ["signup_approved", "signup_approval_denied", "signup_auto_approve"])
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) {
        console.error("history read failed", error.code, error.message);
        throw new HttpError(503, "อ่านประวัติการอนุมัติไม่สำเร็จ");
      }
      const rows = data ?? [];
      const actors = [...new Set(rows.map((r) => (r.actor_id ? String(r.actor_id) : "")).filter(Boolean))];
      const names = new Map<string, string>();
      if (actors.length) {
        const { data: profiles } = await admin.from("profiles").select("user_id,nickname").in("user_id", actors);
        for (const p of profiles ?? []) names.set(p.user_id, p.nickname ?? "");
      }
      return rows.map((r) => {
        const details = (r.details ?? {}) as Record<string, unknown>;
        return {
          id: r.id,
          action: r.action,
          email: typeof details.email === "string" ? details.email : null,
          note: typeof details.note === "string" && details.note ? details.note : null,
          via: typeof details.via === "string" ? details.via : null,
          autoApprove: typeof details.autoApprove === "boolean" ? details.autoApprove : null,
          approvedBy: typeof details.approvedBy === "string" ? details.approvedBy : null,
          actor: r.actor_id ? (names.get(String(r.actor_id)) ?? null) : null,
          createdAt: iso(r.created_at),
        };
      });
    }

    if (req.method === "GET") {
      // NOTE: this file's module constant `URL` shadows the global URL class — use globalThis.
      const url = new globalThis.URL(req.url);
      const view = url.searchParams.get("view");
      const raw = Number(url.searchParams.get("limit") ?? 200);
      const limit = Number.isFinite(raw) ? Math.min(Math.max(Math.trunc(raw), 1), 500) : 200;

      if (view === "history") return responseJson(req, { items: await historyItems(limit) }, 200);

      if (view === "signups") {
        // For the admin's own alert inbox: newest accounts first, confirmed or not.
        const users = await allUsers();
        const items = users
          .filter((u) => Boolean(u.email))
          .sort((a, b) => Date.parse(String(b.created_at)) - Date.parse(String(a.created_at)))
          .slice(0, limit)
          .map((u) => ({ userId: u.id, email: u.email ?? "", createdAt: iso(u.created_at), confirmed: Boolean(u.email_confirmed_at) }));
        return responseJson(req, { items }, 200);
      }

      const items = await pendingItems();
      return responseJson(req, {
        items,
        autoApprove: await autoApproveFlag(),
        counts: { pending: items.length, rejected: items.filter((i) => i.rejectedAt).length },
      }, 200);
    }

    const body = await parseJson(req);
    const action = String(body.action ?? "");

    if (action === "policy") {
      if (typeof body.autoApprove !== "boolean") throw new HttpError(400, "ค่าที่ส่งมาไม่ถูกต้อง");
      await enforceAdminRateLimit(admin, who.user.id);
      const { error } = await admin.from("arcade_admin_settings").upsert(
        { key: "auto_approve_signups", value: body.autoApprove ? "true" : "false", updated_at: new Date().toISOString() },
        { onConflict: "key" },
      );
      if (error) {
        console.error("policy write failed", error.code, error.message);
        throw new HttpError(503, "บันทึกการตั้งค่าไม่สำเร็จ");
      }
      await admin.from("admin_audit_logs").insert({
        actor_id: who.user.id,
        action: "signup_auto_approve",
        entity_type: "settings",
        entity_id: "auto_approve_signups",
        details: { autoApprove: body.autoApprove },
      });
      return responseJson(req, { ok: true, autoApprove: body.autoApprove }, 200);
    }

    if (action === "approve" || action === "deny") {
      const userId = String(body.userId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new HttpError(400, "รหัสบัญชีไม่ถูกต้อง");
      await enforceAdminRateLimit(admin, who.user.id);

      const { data: target, error: getError } = await admin.auth.admin.getUserById(userId);
      if (getError || !target?.user) throw new HttpError(404, "ไม่พบบัญชีนี้");
      const email = target.user.email ?? "";
      const nickname = String(body.nickname ?? "") || null;

      if (action === "deny") {
        const note = String(body.note ?? "").slice(0, 200);
        await admin.from("admin_audit_logs").insert({
          actor_id: who.user.id,
          action: "signup_approval_denied",
          entity_type: "user",
          entity_id: userId,
          details: { email, note, deleted: false },
        });
        // A denial that leaves the account in place is not a denial: it sits in the queue forever.
        // Deleting frees the address so the person can register again properly.
        let deleted = false;
        if (body.deleteAccount !== false) {
          const { error } = await admin.auth.admin.deleteUser(userId);
          deleted = !error;
          if (error) console.error("deny delete failed", error.code, error.message);
          else await admin.from("profiles").delete().eq("user_id", userId);
        }
        return responseJson(req, { ok: true, denied: true, deleted, email }, 200);
      }

      if (target.user.email_confirmed_at) {
        return responseJson(req, { ok: true, alreadyApproved: true, email }, 200);
      }

      // Service role only: this is the switch that replaces clicking the emailed link.
      const { error: updateError } = await admin.auth.admin.updateUserById(userId, { email_confirm: true });
      if (updateError) {
        console.error("email_confirm failed", updateError.message);
        throw new HttpError(503, "อนุมัติบัญชีไม่สำเร็จ");
      }
      await admin.from("admin_audit_logs").insert({
        actor_id: who.user.id,
        action: "signup_approved",
        entity_type: "user",
        entity_id: userId,
        details: { email, approvedBy: me.nickname ?? null },
      });

      // Tell the player they can sign in; the approval itself already succeeded.
      const mailStatus = await sendMail(
        [email],
        "บัญชี Christmas Office Arcade ของคุณเปิดใช้งานแล้ว",
        `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;line-height:1.65;color:#15261f">
           <h2 style="margin:0 0 8px">ยินดีด้วย! บัญชีของคุณเปิดใช้งานแล้ว 🎄</h2>
           <p style="margin:0 0 10px">ผู้ดูแลระบบอนุมัติบัญชี <strong>${escapeHtml(email)}</strong> ของคุณเรียบร้อยแล้ว</p>
           <p style="margin:0 0 16px">เข้าสู่ระบบด้วยอีเมลและรหัสผ่านเดิมได้ทันที ไม่ต้องยืนยันในอีเมลอีก</p>
           <p style="margin:0 0 4px"><a href="${escapeHtml(SITE)}" style="display:inline-block;background:#1f7a4d;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px">เข้าเล่นเลย</a></p>
           <p style="margin:18px 0 0;font-size:13px;color:#6b7c73">Christmas Office Arcade 2026</p>
         </div>`,
      );
      await admin.from("admin_audit_logs").insert({
        actor_id: who.user.id,
        action: "signup_approved_notified",
        entity_type: "user",
        entity_id: userId,
        details: { email, mail: mailStatus },
      });

      // Optional: when auto-approve is on, clear the rest of the queue in one go.
      let alsoApproved = 0;
      if (await autoApproveFlag()) {
        for (const item of await pendingItems()) {
          if (item.userId === userId) continue;
          const { error } = await admin.auth.admin.updateUserById(item.userId, { email_confirm: true });
          if (!error) {
            alsoApproved += 1;
            await admin.from("admin_audit_logs").insert({
              actor_id: who.user.id,
              action: "signup_approved",
              entity_type: "user",
              entity_id: item.userId,
              details: { email: item.email, via: "auto_approve_queue" },
            });
            await sendMail([item.email], "บัญชี Christmas Office Arcade ของคุณเปิดใช้งานแล้ว",
              `<div style="font-family:system-ui,sans-serif;line-height:1.65;color:#15261f">
                 <p>ผู้ดูแลระบบอนุมัติบัญชี <strong>${escapeHtml(item.email)}</strong> ของคุณแล้ว</p>
                 <p>เข้าสู่ระบบได้ทันทีที่ <a href="${escapeHtml(SITE)}">${escapeHtml(SITE)}</a></p></div>`);
          }
        }
      }
      return responseJson(req, { ok: true, approved: true, email, alsoApproved, mail: mailStatus }, 200);
    }

    throw new HttpError(400, "ไม่รู้จักคำขอนี้");
  } catch (error) {
    return errorResponse(req, error);
  }
});
