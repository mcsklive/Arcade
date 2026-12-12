import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";
/* Christmas Office Arcade 2026 — admin approval for new accounts (2026-12-13).
   Request: the admin approves a new signup so the player never has to click a confirmation link.

   How that works here: `mailer_autoconfirm` stays OFF (nobody can sign in with an unverified
   address), and this function is the only way an unverified account becomes usable. An admin sees
   the pending list, checks the address, and approves — which marks the email confirmed in
   `auth.users` (service role) and audits the decision. Two extra switches ride along:

     GET  -> { items: [{ userId, email, nickname, createdAt, emailConfirmed, lastSignInAt }] }
     GET ?view=history[&limit=200] -> { items: [{ id, action, email, note, actor, createdAt, details }] }
     POST -> { action: "approve", userId }            mark the email confirmed (+ auto-approve queue)
          -> { action: "deny",    userId, note? }      audit-only rejection notice
          -> { action: "policy",  autoApprove: bool }  optional: approve new signups automatically

   `autoApprove` is deliberately off by default: with it on, any stranger who signs up gets in.
   Whoever approves still gets the audit row, so the trail never depends on email delivery.
*/

const URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("ARCADE_ALLOWED_ORIGIN") ?? "*").split(",").map((x) => x.trim()).filter(Boolean);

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

    // Pending = an account that exists but has no confirmed email yet.
    async function pendingItems() {
      const { data: listed, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      if (error) throw new HttpError(503, "อ่านรายชื่อบัญชีไม่สำเร็จ");
      const pending = (listed?.users ?? []).filter((u) => !u.email_confirmed_at && Boolean(u.email));
      const ids = pending.map((u) => u.id);
      const names = new Map<string, string | null>();
      if (ids.length) {
        const { data: profiles } = await admin.from("profiles").select("user_id,nickname").in("user_id", ids);
        for (const row of profiles ?? []) names.set(row.user_id, row.nickname);
      }
      return pending.map((u) => ({
        userId: u.id,
        email: u.email ?? "",
        nickname: names.get(u.id) ?? null,
        createdAt: iso(u.created_at),
        lastSignInAt: iso(u.last_sign_in_at),
        emailConfirmed: Boolean(u.email_confirmed_at),
      }));
    }

    async function autoApproveFlag(): Promise<boolean> {
      const { data } = await admin.from("arcade_admin_settings").select("value").eq("key", "auto_approve_signups").maybeSingle();
      return String(data?.value ?? "false") === "true";
    }

    // Approval history: everything this panel did, newest first. Read with the service role so the
    // admin gate above is the only rule (RLS also allows it, but the gate must not depend on it).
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
      const actors = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[];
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
          actor: r.actor_id ? (names.get(r.actor_id) ?? null) : null,
          createdAt: iso(r.created_at),
        };
      });
    }

    if (req.method === "GET") {
      // NOTE: this file's module constant `URL` shadows the global URL class — use globalThis.
      const url = new globalThis.URL(req.url);
      if (url.searchParams.get("view") === "history") {
        const raw = Number(url.searchParams.get("limit") ?? 200);
        const limit = Number.isFinite(raw) ? Math.min(Math.max(Math.trunc(raw), 1), 500) : 200;
        return responseJson(req, { items: await historyItems(limit) }, 200);
      }
      const items = await pendingItems();
      return responseJson(req, { items, autoApprove: await autoApproveFlag() }, 200);
    }

    const body = await parseJson(req);
    const action = String(body.action ?? "");

    if (action === "policy") {
      if (typeof body.autoApprove !== "boolean") throw new HttpError(400, "ค่าที่ส่งมาไม่ถูกต้อง");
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

      const { data: target, error: getError } = await admin.auth.admin.getUserById(userId);
      if (getError || !target?.user) throw new HttpError(404, "ไม่พบบัญชีนี้");
      const email = target.user.email ?? "";

      if (action === "deny") {
        await admin.from("admin_audit_logs").insert({
          actor_id: who.user.id,
          action: "signup_approval_denied",
          entity_type: "user",
          entity_id: userId,
          details: { email, note: String(body.note ?? "").slice(0, 200) },
        });
        return responseJson(req, { ok: true, denied: true, email }, 200);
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
          }
        }
      }
      return responseJson(req, { ok: true, approved: true, email, alsoApproved }, 200);
    }

    throw new HttpError(400, "ไม่รู้จักคำขอนี้");
  } catch (error) {
    return errorResponse(req, error);
  }
});
