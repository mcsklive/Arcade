import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";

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

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function responseJson(req: Request, body: unknown, status = 200): Response {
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

export function preflight(req: Request): Response {
  return responseJson(req, { ok: true });
}

export async function parseJson(req: Request): Promise<Record<string, unknown>> {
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

export async function requirePlayer(req: Request): Promise<{ user: User; admin: SupabaseClient }> {
  if (!URL || !PUBLIC_KEY || !SERVICE_KEY) throw new HttpError(503, "บริการ Arcade ยังตั้งค่าไม่ครบ");
  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) throw new HttpError(401, "กรุณาเข้าสู่ระบบก่อน");
  const accessToken = authorization.slice(7).trim();
  if (!accessToken || accessToken.length > 4096) throw new HttpError(401, "เซสชันไม่ถูกต้อง");

  const userClient = createClient(URL, PUBLIC_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
  if (userError || !userData.user) throw new HttpError(401, "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");

  const admin = createClient(URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: profile, error: profileError } = await admin
    .from("profiles").select("account_status").eq("user_id", userData.user.id).maybeSingle();
  if (profileError) {
    console.error("Arcade profile lookup failed", profileError.code);
    throw new HttpError(503, "ระบบโปรไฟล์ยังไม่พร้อม โปรดลองอีกครั้งภายหลัง");
  }
  if (!profile || profile.account_status !== "active") throw new HttpError(403, "บัญชีนี้ยังไม่สามารถใช้ Arcade ได้");
  return { user: userData.user, admin };
}

export async function enforceRateLimit(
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

export function validIdempotencyKey(req: Request, body: Record<string, unknown>): string {
  const key = req.headers.get("idempotency-key") ?? body.idempotencyKey;
  if (typeof key !== "string" || key.length < 8 || key.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(key)) {
    throw new HttpError(400, "ไม่พบรหัสคำขอที่ถูกต้อง");
  }
  return key;
}

export function errorResponse(req: Request, error: unknown): Response {
  if (error instanceof HttpError) return responseJson(req, { error: error.message }, error.status);
  console.error("Unhandled Arcade Edge Function error", error);
  return responseJson(req, { error: "ระบบขัดข้องชั่วคราว โปรดลองอีกครั้งภายหลัง" }, 500);
}
